// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import { Text, type Container, type Graphics } from 'pixi.js';
import { AdjustTool } from '../adjust/AdjustTool';
import { GRAB_HOLD_MS } from '../interaction/constants';
import type { AdjustTargets, GraphToolHost, ToolPointer } from '../interaction/types';
import { adjustHost, mark, pointer, sampleTargets, segment } from './adjust-test.helpers';

function setup(options: { targets?: AdjustTargets; host?: Partial<GraphToolHost> } = {}) {
  const host = adjustHost(options.host);
  let time = 0;
  let timer: { at: number; callback: () => void } | null = null;
  const tool = new AdjustTool(host, {
    now: () => time,
    setTimer: (callback, ms) => (timer = { at: time + ms, callback }),
    clearTimer: () => { timer = null; },
    requestFrame: () => 1,
    cancelFrame: () => undefined,
  });
  tool.setTargets(options.targets ?? sampleTargets());
  tool.activate();
  tool.sync();
  const layer = host.overlayRoot.children[0] as Container;
  const preview = layer.children[1] as Graphics;
  const emitted = (name: string) => host.emit.mock.calls
    .filter(([event]: [string]) => event === name).map(([, payload]: [string, unknown]) => payload);
  return {
    host, tool, emitted,
    drops: () => emitted('adjustDrop'),
    taps: () => emitted('adjustTap') as Array<{ target: unknown }>,
    ring: () => host.overlayRoot.children[1],
    previewed: () => preview.context.instructions.length > 0,
    bubble: () => layer.children.find((child): child is Text => child instanceof Text)?.text ?? null,
    cursor: () => host.setCursor.mock.calls.at(-1)?.[0],
    wait: (ms: number) => {
      time += ms;
      if (timer && time >= timer.at) {
        const { callback } = timer;
        timer = null;
        callback();
      }
    },
  };
}
type Kit = ReturnType<typeof setup>;

const finger = (x: number, y: number) => pointer(x, y, 'touch');

function slide({ tool }: Pick<Kit, 'tool'>, from: ToolPointer, ...to: ToolPointer[]) {
  const taken = tool.onPointerDown(from);
  to.forEach((point) => tool.onPointerMove(point));
  tool.onPointerUp(to.at(-1) ?? from);
  return taken;
}

/** Appui maintenu jusqu'à la prise. */
function hold({ tool, wait }: Kit, at: ToolPointer) {
  expect(tool.onPointerDown(at)).toBe(false);
  wait(GRAB_HOLD_MS);
}

describe('AdjustTool à la souris', () => {
  it('le survol dit ce qui sera saisi', () => {
    const kit = setup();
    const { tool, cursor } = kit;
    const cursorAt = (x: number, y: number) => {
      tool.onHover(pointer(x, y));
      return cursor();
    };
    expect(cursorAt(200, 115)).toBe('ew-resize');
    expect(cursorAt(350, 300)).toBe('grab');
    expect(cursorAt(250, 130)).toBe('grab');
    // Premier état : son début est celui de la chronique, il ne se déplace pas.
    expect(cursorAt(150, 100)).toBe('default');
    expect(cursorAt(250, 270)).toBe('default');
    cursorAt(200, 115);
    expect(kit.host.setHoverSuppressed).toHaveBeenLastCalledWith(true);
    tool.onHover(null);
    expect(cursor()).toBeNull();
    expect(kit.host.setHoverSuppressed).toHaveBeenLastCalledWith(false);
  });

  it('prend au seuil de 4 px, suit le pointeur et émet l’instant exact', () => {
    const kit = setup();
    const { tool, host, drops, previewed, bubble } = kit;
    expect(tool.onPointerDown(pointer(200, 115))).toBe(true);
    tool.onPointerMove(pointer(204, 115));
    expect(previewed()).toBe(false);
    tool.onPointerMove(pointer(205, 115));
    expect(previewed()).toBe(true);
    expect(bubble()).toBe('1050 ms');
    tool.onPointerMove(pointer(230, 140));
    expect(drops()).toEqual([]);
    tool.onPointerUp(pointer(230, 140));
    expect(drops()).toEqual([{ gesture: 'move-mark', id: 'm1', categoryId: 'lieu', toMs: 1300 }]);
    expect(host.takeGesture).not.toHaveBeenCalled();
    expect(kit.ring()).toBeUndefined();
  });

  it('borne, puis accroche dans les bornes', () => {
    const kit = setup();
    slide(kit, pointer(200, 115), pointer(400, 115));
    expect(kit.drops()).toEqual([expect.objectContaining({ toMs: 1999 })]);

    const other = setup();
    const snapTime = jest.fn((ms: number) => Math.round(ms / 500) * 500);
    other.tool.setOptions({ snapTime, formatTime: (ms) => `t${ms}` });
    other.tool.onPointerDown(pointer(200, 115));
    other.tool.onPointerMove(pointer(240, 115));
    expect(snapTime).toHaveBeenLastCalledWith(1400, { msPerPixel: 10, min: 1, max: 1999, fromMs: 1000, categoryId: 'lieu' });
    expect(other.bubble()).toBe('t1500');
    other.tool.onPointerUp(pointer(295, 115));
    expect(other.drops()).toEqual([expect.objectContaining({ toMs: 1999 })]);
  });

  it('bornes infinies', () => {
    const kit = setup({
      targets: sampleTargets({ marks: [mark({ minMs: -Infinity, maxMs: Infinity })] }),
    });
    slide(kit, pointer(200, 115), pointer(900, 115));
    // Le relevé s'arrête au bord du tracé.
    expect(kit.drops()).toEqual([expect.objectContaining({ toMs: 4000 })]);
  });

  it('revenir au départ n’émet rien, même avec un accrochage', () => {
    const kit = setup();
    kit.tool.setOptions({ snapTime: (ms) => ms + 70 });
    slide(kit, pointer(200, 115), pointer(260, 115), pointer(200, 118));
    expect(kit.drops()).toEqual([]);
    expect(kit.taps()).toEqual([]);
    expect(kit.previewed()).toBe(false);
    expect(kit.bubble()).toBeNull();
  });

  it('déplace un événement', () => {
    const kit = setup();
    slide(kit, pointer(352, 300), pointer(372, 280));
    expect(kit.drops()).toEqual([{ gesture: 'move-mark', id: 'e', categoryId: 'appel', toMs: 2700 }]);
  });

  it('une marque sans marge ne se prend pas mais se touche', () => {
    const kit = setup({ targets: sampleTargets({ marks: [mark({ minMs: 1000, maxMs: 1000 })], segments: [] }) });
    expect(slide(kit, pointer(200, 115))).toBe(false);
    slide(kit, pointer(200, 115), pointer(260, 115));
    expect(kit.drops()).toEqual([]);
    expect(kit.taps()).toHaveLength(1);
  });
});

describe('AdjustTool au doigt', () => {
  it('un balayage ne prend rien et n’émet rien', () => {
    const kit = setup();
    const { tool, host, wait, ring } = kit;
    expect(tool.onPointerDown(finger(200, 115))).toBe(false);
    expect(host.holdGesture).toHaveBeenCalledWith(1);
    expect(ring()!.visible).toBe(true);
    host.releaseHold.mockClear();
    tool.onPointerMove(finger(213, 115));
    expect(ring()!.visible).toBe(false);
    expect(host.releaseHold).toHaveBeenCalledWith(1);
    wait(GRAB_HOLD_MS);
    tool.onPointerMove(finger(260, 115));
    tool.onPointerUp(finger(260, 115));
    expect(host.takeGesture).not.toHaveBeenCalled();
    expect([...kit.drops(), ...kit.taps()]).toEqual([]);
  });

  it('appui maintenu puis glisser : prend le geste, l’anneau suit, émet au relâchement', () => {
    const kit = setup();
    const { tool, host, ring, wait } = kit;
    const vibrate = jest.fn();
    Object.assign(navigator, { vibrate });
    tool.onPointerDown(finger(200, 115));
    // Tremblement toléré : il ne compte pas dans le déplacement.
    tool.onPointerMove(finger(208, 120));
    wait(GRAB_HOLD_MS - 1);
    expect(host.takeGesture).not.toHaveBeenCalled();
    wait(1);
    expect(host.takeGesture).toHaveBeenCalledWith(1);
    expect(vibrate).toHaveBeenCalledWith([15, 40, 15]);
    expect(kit.bubble()).toBe('1000 ms');
    tool.onPointerMove(finger(238, 90));
    expect([ring()!.visible, ring()!.x, ring()!.y]).toEqual([true, 238, 90]);
    tool.onPointerUp(finger(238, 90));
    expect(ring()!.visible).toBe(false);
    expect(kit.drops()).toEqual([{ gesture: 'move-mark', id: 'm1', categoryId: 'lieu', toMs: 1300 }]);
    delete (navigator as { vibrate?: unknown }).vibrate;
  });

  it('un appui complet relâché sans déplacement, ou presque, n’émet rien', () => {
    const kit = setup();
    hold(kit, finger(200, 115));
    kit.tool.onPointerMove(finger(204, 117));
    kit.tool.onPointerUp(finger(203, 118));
    expect([...kit.drops(), ...kit.taps()]).toEqual([]);
    expect(kit.previewed()).toBe(false);
  });

  it('relâché avant la fin, même lentement : un toucher', () => {
    const kit = setup();
    kit.tool.onPointerDown(finger(200, 115));
    kit.wait(GRAB_HOLD_MS - 50);
    kit.tool.onPointerUp(finger(203, 115));
    expect(kit.emitted('adjustTap')).toEqual([{
      target: { kind: 'mark', id: 'm1', categoryId: 'lieu', observableName: 'Salon', timeMs: 1000 },
      client: { x: 208, y: 122 },
      pointerType: 'touch',
    }]);
    expect(kit.host.takeGesture).not.toHaveBeenCalled();
  });

  it('ne fait rien si le pointeur ne peut plus être pris', () => {
    const kit = setup({ host: { takeGesture: () => false } });
    hold(kit, finger(200, 115));
    kit.tool.onPointerMove(finger(260, 115));
    kit.tool.onPointerUp(finger(260, 115));
    expect([...kit.drops(), ...kit.taps()]).toEqual([]);
    expect(kit.ring()!.visible).toBe(false);
  });
});

describe('AdjustTool : cibles trop rapprochées', () => {
  const targets = () => sampleTargets({
    marks: [mark(), mark({ id: 'm2', atMs: 1300, observableName: 'Cuisine', previousObservableName: 'Salon' })],
    segments: [],
  });

  it('les zones suivent le pointeur : larges au doigt, étroites à la souris', () => {
    const kit = setup({ targets: targets() });
    expect(kit.emitted('adjustDensity')).toEqual([{ disabledCount: 0, offered: 2 }]);
    kit.tool.sync();
    slide(kit, finger(450, 270));
    expect(kit.emitted('adjustDensity')).toEqual([
      { disabledCount: 0, offered: 2 }, { disabledCount: 2, offered: 0 },
    ]);
    kit.tool.onHover(pointer(450, 270));
    expect(kit.emitted('adjustDensity')).toHaveLength(3);
  });

  it('une marque immobile ne compte ni comme offerte ni comme désactivée', () => {
    const kit = setup({ targets: sampleTargets({ marks: [mark({ minMs: 1000, maxMs: 1000 })], segments: [] }) });
    expect(kit.emitted('adjustDensity')).toEqual([{ disabledCount: 0, offered: 0 }]);
    expect(kit.tool.getScreenTargets()).toEqual([expect.objectContaining({ id: 'm1', offered: false })]);
  });

  it('ne se prennent pas, et un toucher le dit', () => {
    const kit = setup({ targets: targets() });
    hold(kit, finger(202, 115));
    expect(kit.host.takeGesture).not.toHaveBeenCalled();
    expect(kit.ring()).toBeUndefined();
    kit.tool.onPointerUp(finger(202, 115));
    expect(kit.taps()).toEqual([expect.objectContaining({
      target: { kind: 'dense', id: 'm1', categoryId: 'lieu', observableName: 'Salon', timeMs: 1000 },
    })]);
  });
});

describe('AdjustTool : segments', () => {
  it('à l’horizontale : décalage borné, accroché sur son début', () => {
    const kit = setup();
    const snapTime = jest.fn((ms: number) => ms + 5);
    kit.tool.setOptions({ snapTime });
    kit.tool.onPointerDown(pointer(250, 130));
    kit.tool.onPointerMove(pointer(280, 133));
    expect(snapTime).toHaveBeenLastCalledWith(1300, { msPerPixel: 10, min: 1, max: 2999, fromMs: 1000, categoryId: 'lieu' });
    expect(kit.bubble()).toBe('1305 ms – 2305 ms');
    // Le sens est verrouillé : descendre ensuite ne change pas de ligne.
    kit.tool.onPointerUp(pointer(280, 165));
    expect(kit.drops()).toEqual([{ gesture: 'move-segment', id: 's1', categoryId: 'lieu', deltaMs: 305 }]);
  });

  it('à la verticale : se pose sur la ligne la plus proche', () => {
    const kit = setup();
    kit.tool.onPointerDown(pointer(250, 130));
    kit.tool.onPointerMove(pointer(252, 138));
    expect(kit.bubble()).toBe('1000 ms – 2000 ms');
    kit.tool.onPointerMove(pointer(252, 150));
    expect(kit.bubble()).toBe('Terrasse');
    kit.tool.onPointerUp(pointer(300, 102));
    expect(kit.drops()).toEqual([
      { gesture: 'change-row', id: 's1', categoryId: 'lieu', observableName: 'Cuisine' },
    ]);
  });

  it('revenir sur sa ligne n’émet rien ; en frise, seulement l’horizontale', () => {
    const kit = setup();
    slide(kit, pointer(250, 130), pointer(250, 160), pointer(250, 128));
    slide(kit, pointer(400, 220), pointer(402, 300));
    expect(kit.drops()).toEqual([{ gesture: 'move-segment', id: 'f2', categoryId: 'frise', deltaMs: 20 }]);
  });

  it('trop étroit : ne se prend pas, se touche', () => {
    const kit = setup({
      targets: sampleTargets({ marks: [mark(), mark({ id: 'm2', atMs: 1600 })], segments: [segment({ endMs: 1600 })] }),
    });
    // Entre les deux zones (22 px chacune), sur la ligne : 16 px libres.
    hold(kit, finger(230, 131));
    expect(kit.host.takeGesture).not.toHaveBeenCalled();
    kit.tool.onPointerUp(finger(230, 131));
    expect(kit.taps()).toEqual([expect.objectContaining({
      target: { kind: 'segment', id: 's1', categoryId: 'lieu', observableName: 'Salon', timeMs: 1300 },
    })]);
  });

  it('décalage sans limite d’un état ouvert', () => {
    const kit = setup({
      targets: sampleTargets({
        marks: [mark({ maxMs: Infinity })],
        segments: [segment({ endMs: null, endMarkId: null, maxDeltaMs: Infinity })],
      }),
      host: { getOpenStateEndMs: () => 2000 },
    });
    kit.tool.onPointerDown(pointer(250, 130));
    kit.tool.onPointerMove(pointer(290, 130));
    expect(kit.bubble()).toBe('1400 ms');
    kit.tool.onPointerUp(pointer(290, 130));
    expect(kit.drops()).toEqual([expect.objectContaining({ deltaMs: 400 })]);
  });
});

describe('AdjustTool : toucher', () => {
  it('ligne, bandeau et vide', () => {
    const kit = setup({ targets: sampleTargets({ segments: [] }) });
    slide(kit, pointer(250, 101));
    slide(kit, pointer(300, 210));
    slide(kit, pointer(250, 270));
    slide(kit, pointer(50, 100));
    expect(kit.taps().map(({ target }) => target)).toEqual([
      { kind: 'row', categoryId: 'lieu', observableName: 'Cuisine', timeMs: 1500 },
      { kind: 'row', categoryId: 'frise', timeMs: 2000 },
      { kind: 'none', timeMs: 1500 },
    ]);
  });

  it('une pastille d’infobulle consomme le toucher', () => {
    const kit = setup({ host: { toggleTooltip: () => true } });
    slide(kit, pointer(250, 130));
    expect(kit.taps()).toEqual([]);
  });

  it('un déplacement du graphe n’est pas un toucher', () => {
    const kit = setup();
    expect(slide(kit, pointer(250, 270), pointer(300, 270), pointer(250, 270))).toBe(false);
    expect(kit.taps()).toEqual([]);
  });
});

describe('AdjustTool : interruption et aperçu figé', () => {
  it.each<[string, (tool: AdjustTool) => void]>([
    ['onPointerCancel', (tool) => tool.onPointerCancel()],
    ['deactivate', (tool) => tool.deactivate()],
    ['setTargets', (tool) => tool.setTargets(sampleTargets())],
  ])('%s retire aperçu et anneau, sans rien émettre', (_name, interrupt) => {
    const kit = setup();
    hold(kit, finger(200, 115));
    kit.tool.onPointerMove(finger(260, 115));
    expect(kit.previewed()).toBe(true);
    interrupt(kit.tool);
    expect(kit.previewed()).toBe(false);
    expect(kit.bubble()).toBeNull();
    expect(kit.ring()!.visible).toBe(false);
    kit.tool.onPointerUp(finger(260, 115));
    expect([...kit.drops(), ...kit.taps()]).toEqual([]);
  });

  it('l’aperçu relâché reste jusqu’au dessin suivant ; d’ici là rien ne se prend', () => {
    const kit = setup();
    const { tool, previewed } = kit;
    slide(kit, pointer(200, 115), pointer(230, 115));
    expect(previewed()).toBe(true);
    expect(kit.bubble()).toBeNull();
    // Ni un déplacement de la vue, ni de nouvelles cibles, ni une interruption ne le retirent.
    tool.setTargets(sampleTargets());
    tool.syncPositions();
    tool.onPointerCancel();
    expect(previewed()).toBe(true);
    expect(slide(kit, pointer(350, 300), pointer(380, 300))).toBe(false);
    expect(kit.drops()).toHaveLength(1);

    tool.sync();
    expect(previewed()).toBe(false);
    slide(kit, pointer(350, 300), pointer(380, 300));
    expect(kit.drops()).toHaveLength(2);
  });

  it('écriture refusée pendant l’émission : clearPreview rend les cibles aussitôt', () => {
    const kit = setup();
    kit.host.emit.mockImplementation((event: string) => {
      if (event === 'adjustDrop') kit.tool.clearPreview();
    });
    slide(kit, pointer(200, 115), pointer(230, 115));
    expect(kit.previewed()).toBe(false);
    expect(slide(kit, pointer(200, 115))).toBe(true);
  });

  it('un dessin pendant un glisser garde le geste', () => {
    const kit = setup();
    kit.tool.onPointerDown(pointer(200, 115));
    kit.tool.onPointerMove(pointer(230, 115));
    kit.tool.sync();
    expect(kit.previewed()).toBe(true);
    kit.tool.onPointerUp(pointer(230, 115));
    expect(kit.drops()).toHaveLength(1);
  });
});
