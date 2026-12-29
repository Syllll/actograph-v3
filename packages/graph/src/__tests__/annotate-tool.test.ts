// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import type { ResolvedAnnotation } from '@actograph/core';
import { AnnotateTool } from '../annotations/AnnotateTool';
import { AnnotationOverlay } from '../annotations/AnnotationOverlay';
import { GRAB_HOLD_MS } from '../interaction/constants';
import type { ToolPointer } from '../interaction/types';
import { fakeHost, note, zone } from './annotation-test.helpers';

function setup(items: ResolvedAnnotation[] = []) {
  const host = fakeHost();
  const overlay = new AnnotationOverlay(host);
  overlay.update({ items });
  const timers: Array<() => void> = [];
  const frames: Array<() => void> = [];
  let time = 0;
  const tool = new AnnotateTool(host, overlay, {
    now: () => time,
    setTimer: (callback) => timers.push(callback) - 1,
    clearTimer: (handle) => { timers[handle as number] = () => undefined; },
    requestFrame: (callback) => frames.push(callback),
    cancelFrame: () => { frames.length = 0; },
  });
  const ring = () => host.overlayRoot.children[0];
  return {
    host, overlay, tool, ring,
    hold: () => { time += GRAB_HOLD_MS; timers.splice(0).forEach((callback) => callback()); },
    frame: (ms: number) => { time += ms; frames.splice(0).forEach((callback) => callback()); },
  };
}

function pointer(x: number, y: number, pointerType: ToolPointer['pointerType'] = 'mouse'): ToolPointer {
  return { pointerId: 1, pointerType, x, y, clientX: x + 5, clientY: y + 7, button: 0 };
}

function gesture(tool: AnnotateTool, from: ToolPointer, to: ToolPointer = from) {
  const taken = tool.onPointerDown(from);
  tool.onPointerMove(to);
  tool.onPointerUp(to);
  return taken;
}

/** Un point du libellé de la zone d'essai. */
const LABEL: [number, number] = [260, 60];

/** Bulle de la note d'essai : centrée en (280, 160). */
const BUBBLE = [280, 160] as const;

describe('AnnotateTool : toucher', () => {
  it('ouvre l’annotation touchée', () => {
    const { tool, host } = setup([note()]);
    expect(gesture(tool, pointer(...BUBBLE))).toBe(true);
    expect(host.emit).toHaveBeenCalledWith('annotationTap', { id: 'n', client: { x: 285, y: 167 } });
  });

  it('crée une note sur la ligne sous le point, sinon à une hauteur relative', () => {
    const { tool, host } = setup();
    expect(gesture(tool, pointer(300, 100))).toBe(false);
    expect(host.emit).toHaveBeenLastCalledWith('annotationCreate', {
      kind: 'note', atMs: 2000, categoryId: 'cat', observableName: 'On', client: { x: 305, y: 107 },
    });
    gesture(tool, pointer(300, 200, 'touch'));
    expect(host.emit).toHaveBeenLastCalledWith('annotationCreate', {
      kind: 'note', atMs: 2000, yRatio: 0.5, client: { x: 305, y: 207 },
    });
  });

  it('ne crée rien hors du tracé ni après un déplacement du graphe', () => {
    const { tool, host } = setup();
    gesture(tool, pointer(50, 100));
    gesture(tool, pointer(300, 100), pointer(340, 100));
    gesture(tool, pointer(300, 100, 'touch'), pointer(340, 100, 'touch'));
    expect(host.emit).not.toHaveBeenCalled();
  });
});

describe('AnnotateTool : prise en main', () => {
  it('à la souris, déplace la bulle sans attendre et garde l’aperçu', () => {
    const { tool, host, overlay, ring } = setup([note()]);
    const preview = jest.spyOn(overlay, 'setPreview');
    expect(gesture(tool, pointer(...BUBBLE), pointer(300, 150))).toBe(true);
    expect(ring()).toBeUndefined();
    expect(host.takeGesture).not.toHaveBeenCalled();
    expect(host.emit).toHaveBeenCalledWith('annotationChange', {
      id: 'n', patch: { offset: { dx: 100, dy: 50 } },
    });
    expect(preview).toHaveBeenLastCalledWith('n', { offset: { dx: 100, dy: 50 } });
  });

  it('au doigt, remplit l’anneau puis prend le geste', () => {
    const { tool, host, ring, hold, frame } = setup([note()]);
    expect(tool.onPointerDown(pointer(...BUBBLE, 'touch'))).toBe(false);
    expect(ring()!.visible).toBe(true);
    host.requestRender.mockClear();
    frame(100);
    expect(host.requestRender).toHaveBeenCalled();
    expect(host.takeGesture).not.toHaveBeenCalled();
    hold();
    expect(host.takeGesture).toHaveBeenCalledWith(1);
    expect(ring()!.visible).toBe(true);
    tool.onPointerMove(pointer(300, 150, 'touch'));
    expect([ring()!.x, ring()!.y]).toEqual([300, 150]);
    tool.onPointerUp(pointer(300, 150, 'touch'));
    expect(ring()!.visible).toBe(false);
    expect(host.emit).toHaveBeenCalledWith('annotationChange', {
      id: 'n', patch: { offset: { dx: 100, dy: 50 } },
    });
  });

  it('au doigt, ni le tremblement de l’appui ni celui du relâchement ne déplacent la bulle', () => {
    const { tool, host, hold } = setup([note()]);
    tool.onPointerDown(pointer(...BUBBLE, 'touch'));
    expect(host.holdGesture).toHaveBeenCalledWith(1);
    tool.onPointerMove(pointer(288, 164, 'touch'));
    hold();
    tool.onPointerUp(pointer(290, 162, 'touch'));
    expect(host.emit).not.toHaveBeenCalled();
  });

  it('abandonne si le doigt bouge avant la fin de l’appui', () => {
    const { tool, host, ring, hold } = setup([note()]);
    tool.onPointerDown(pointer(...BUBBLE, 'touch'));
    tool.onPointerMove(pointer(320, 160, 'touch'));
    expect(ring()!.visible).toBe(false);
    hold();
    tool.onPointerUp(pointer(320, 160, 'touch'));
    expect(host.takeGesture).not.toHaveBeenCalled();
    expect(host.emit).not.toHaveBeenCalled();
  });

  it('ne fait rien si le pointeur ne peut plus être pris', () => {
    const { tool, host, hold } = setup([note()]);
    host.takeGesture.mockReturnValue(false);
    tool.onPointerDown(pointer(...BUBBLE, 'touch'));
    hold();
    tool.onPointerMove(pointer(320, 160, 'touch'));
    tool.onPointerUp(pointer(320, 160, 'touch'));
    expect(host.emit).not.toHaveBeenCalled();
  });

  it('n’émet rien en revenant au point de départ, et retire l’aperçu', () => {
    const { tool, host, overlay } = setup([note()]);
    tool.onPointerDown(pointer(...BUBBLE));
    tool.onPointerMove(pointer(320, 170));
    tool.onPointerMove(pointer(...BUBBLE));
    tool.onPointerUp(pointer(...BUBBLE));
    expect(host.emit).not.toHaveBeenCalled();
    expect((overlay.getLayout('n') as { bubble: { left: number } }).bubble.left).toBeLessThan(280);
  });
});

describe('AnnotateTool : glisser chaque partie', () => {
  const patchAfter = (item: ResolvedAnnotation, from: [number, number], to: [number, number]) => {
    const { tool, host } = setup([item]);
    gesture(tool, pointer(...from), pointer(...to));
    expect(host.emit).toHaveBeenCalledTimes(1);
    expect(host.emit.mock.calls[0]![0]).toBe('annotationChange');
    return (host.emit.mock.calls[0]![1] as { patch: unknown }).patch;
  };

  it('pointe : nouvel instant et nouvelle ligne', () => {
    expect(patchAfter(note(), [200, 100], [250, 105]))
      .toEqual({ atMs: 1500, categoryId: 'cat', observableName: 'On' });
  });

  it('pointe hors ligne : hauteur relative', () => {
    expect(patchAfter(note(), [200, 100], [250, 200]))
      .toEqual({ atMs: 1500, categoryId: null, observableName: null, yRatio: 0.5 });
  });

  it('pastille : déplace la pointe', () => {
    expect(patchAfter(note({ show: 'hover' }), [200, 100], [250, 100]))
      .toEqual({ atMs: 1500, categoryId: 'cat', observableName: 'On' });
  });

  it('bords de zone, sans se croiser', () => {
    expect(patchAfter(zone(), [250, 300], [280, 300])).toEqual({ atMs: 1800 });
    expect(patchAfter(zone(), [250, 300], [480, 300])).toEqual({ atMs: 2440 });
    expect(patchAfter(zone(), [350, 300], [380, 300])).toEqual({ toMs: 2800 });
    expect(patchAfter(zone(), [350, 300], [120, 300])).toEqual({ toMs: 1560 });
  });

  it('libellé de zone : les deux bords, en gardant la durée', () => {
    expect(patchAfter(zone(), LABEL, [LABEL[0] + 30, 300])).toEqual({ atMs: 1800, toMs: 2800 });
  });

  it('une zone glissée au loin garde 40 px dans le tracé', () => {
    // Tracé de 100 à 500 px, zone de 100 px.
    expect(patchAfter(zone(), LABEL, [2000, 60])).toEqual({ atMs: 3600, toMs: 4600 });
    expect(patchAfter(zone(), LABEL, [-2000, 60])).toEqual({ atMs: -600, toMs: 400 });
    // Une zone plus étroite reste entière.
    expect(patchAfter(zone({ toMs: 1800, text: 'P' }), [257, 60], [2000, 60])).toEqual({ atMs: 3700, toMs: 4000 });
  });
});

describe('AnnotateTool : tracer une zone', () => {
  it('à la souris, trace depuis un point vide, avec la catégorie du départ', () => {
    const { tool, host, overlay } = setup();
    tool.setKind('zone');
    expect(gesture(tool, pointer(300, 100), pointer(200, 250))).toBe(true);
    expect(host.emit).toHaveBeenCalledWith('annotationCreate', {
      kind: 'zone', atMs: 1000, toMs: 2000, rows: [{ categoryId: 'cat' }], client: { x: 205, y: 257 },
    });
    expect(overlay.container.children).toHaveLength(1);
  });

  it('au doigt, après l’appui maintenu', () => {
    const { tool, host, hold } = setup();
    tool.setKind('zone');
    expect(tool.onPointerDown(pointer(300, 200, 'touch'))).toBe(false);
    hold();
    tool.onPointerMove(pointer(400, 200, 'touch'));
    tool.onPointerUp(pointer(400, 200, 'touch'));
    expect(host.emit).toHaveBeenCalledWith('annotationCreate', {
      kind: 'zone', atMs: 2000, toMs: 3000, client: { x: 405, y: 207 },
    });
  });

  it.each(['mouse', 'touch'] as const)('dans une zone existante : pose une bulle ou trace une autre zone (%s)', (type) => {
    const { tool, host, hold } = setup([zone()]);
    gesture(tool, pointer(300, 200, type));
    expect(host.emit).toHaveBeenLastCalledWith('annotationCreate', expect.objectContaining({ kind: 'note', atMs: 2000 }));
    tool.setKind('zone');
    tool.onPointerDown(pointer(300, 200, type));
    if (type === 'touch') hold();
    tool.onPointerMove(pointer(340, 200, type));
    tool.onPointerUp(pointer(340, 200, type));
    expect(host.emit).toHaveBeenLastCalledWith('annotationCreate', expect.objectContaining({
      kind: 'zone', atMs: 2000, toMs: 2400,
    }));
    expect(host.emit).toHaveBeenCalledTimes(2);
  });

  it('ignore moins de 6 px et un simple toucher', () => {
    const { tool, host } = setup();
    tool.setKind('zone');
    gesture(tool, pointer(300, 200), pointer(305, 200));
    gesture(tool, pointer(300, 200));
    expect(host.emit).not.toHaveBeenCalled();
  });
});

describe('AnnotateTool : flèches et doubles flèches', () => {
  /** De x 200 à 400, au milieu du tracé. */
  const BODY: [number, number] = [300, 200];
  const changes = (item: ResolvedAnnotation, from: [number, number], to: [number, number]) => {
    const { tool, host } = setup([item]);
    gesture(tool, pointer(...from), pointer(...to));
    return host.emit.mock.calls.map((call) => (call[1] as { patch: unknown }).patch);
  };

  it.each(['arrow', 'span'] as const)('%s : le corps se déplace dans le temps, en hauteur ou les deux', (shape) => {
    const item = zone({ shape, atMs: 1000, toMs: 3000, yRatio: 0.5 });
    expect(changes(item, BODY, [300, 240])).toEqual([{ offset: { dx: 0, dy: 40 } }]);
    expect(changes(item, BODY, [330, 200])).toEqual([{ atMs: 1300, toMs: 3300 }]);
    expect(changes(item, BODY, [330, 240]))
      .toEqual([{ atMs: 1300, toMs: 3300, offset: { dx: 0, dy: 40 } }]);
    expect(changes(item, [398, 200], [430, 240])).toEqual([{ toMs: 3320 }]);
  });

  it('une bande sur tout le tracé ne change pas de hauteur par son texte', () => {
    expect(changes(zone(), LABEL, [LABEL[0], 200])).toEqual([]);
    expect(changes(zone(), LABEL, [LABEL[0] + 30, 200])).toEqual([{ atMs: 1800, toMs: 2800 }]);
  });

  it('crée à la hauteur de la catégorie, sinon à une hauteur relative, et l’ébauche prend le style', () => {
    const { tool, host, overlay } = setup();
    tool.setKind('zone', { shape: 'arrow', color: 'red' });
    tool.onPointerDown(pointer(300, 100));
    tool.onPointerMove(pointer(400, 100));
    expect(overlay.getLayout('__draft__')).toMatchObject({ kind: 'zone', shape: 'arrow', color: 'red' });
    tool.onPointerUp(pointer(400, 100));
    expect(host.emit.mock.calls[0]![1]).toStrictEqual({
      kind: 'zone', atMs: 2000, toMs: 3000, rows: [{ categoryId: 'cat' }],
      client: { x: 405, y: 107 },
    });
    gesture(tool, pointer(300, 200), pointer(400, 200));
    expect(host.emit.mock.calls[1]![1]).toStrictEqual({
      kind: 'zone', atMs: 2000, toMs: 3000, yRatio: 0.5, offset: { dx: 0, dy: 0 }, client: { x: 405, y: 207 },
    });
  });

  it('une flèche peut partir sous le tracé, pas une bande', () => {
    const { tool, host } = setup();
    // Le tracé finit à y = 350.
    tool.setKind('zone', { shape: 'band', color: 'yellow' });
    expect(gesture(tool, pointer(300, 380), pointer(400, 380))).toBe(false);
    expect(host.emit).not.toHaveBeenCalled();
    tool.setKind('zone', { shape: 'arrow', color: 'yellow' });
    expect(gesture(tool, pointer(300, 380), pointer(400, 380))).toBe(true);
    expect(host.emit.mock.calls[0]![1]).toStrictEqual({
      kind: 'zone', atMs: 2000, toMs: 3000, yRatio: 1, offset: { dx: 0, dy: 30 }, client: { x: 405, y: 387 },
    });
  });

  it('une bande créée n’a ni écart ni hauteur, même hors ligne', () => {
    const { tool, host } = setup();
    tool.setKind('zone', { shape: 'band', color: 'blue' });
    gesture(tool, pointer(300, 200), pointer(400, 200));
    expect(host.emit.mock.calls[0]![1]).toStrictEqual({
      kind: 'zone', atMs: 2000, toMs: 3000, client: { x: 405, y: 207 },
    });
  });
});

describe('AnnotateTool : interruption et survol', () => {
  it.each(['onPointerCancel', 'deactivate'] as const)('%s retire aperçu, ébauche et anneau', (method) => {
    const { tool, host, overlay, ring, hold } = setup([note()]);
    tool.onPointerDown(pointer(...BUBBLE));
    tool.onPointerMove(pointer(320, 170));
    tool[method]();
    tool.onPointerUp(pointer(320, 170));
    expect((overlay.getLayout('n') as { bubble: { left: number } }).bubble.left).toBeLessThan(280);

    tool.setKind('zone');
    tool.onPointerDown(pointer(400, 300));
    tool.onPointerMove(pointer(450, 300));
    tool[method]();
    expect(overlay.container.children).toHaveLength(1);

    tool.onPointerDown(pointer(400, 300, 'touch'));
    tool[method]();
    hold();
    expect(ring()!.visible).toBe(false);
    expect(host.emit).not.toHaveBeenCalled();
  });

  it('une interruption hors prise laisse l’aperçu d’un glisser relâché', () => {
    const { tool, overlay } = setup([note()]);
    gesture(tool, pointer(...BUBBLE), pointer(300, 150));
    const preview = jest.spyOn(overlay, 'setPreview');
    tool.onPointerCancel();
    expect(preview).not.toHaveBeenCalled();
  });

  it('annotations redonnées pendant un glisser : il continue si la sienne n’a pas changé', () => {
    const { tool, host, overlay } = setup([note()]);
    tool.onPointerDown(pointer(...BUBBLE));
    tool.onPointerMove(pointer(300, 150));
    overlay.update({ items: [note(), zone()] });
    tool.onItemsReplaced();
    const bubbleLeft = () => (overlay.getLayout('n') as { bubble: { left: number } }).bubble.left;
    const moved = bubbleLeft();
    tool.onPointerUp(pointer(300, 150));
    expect(bubbleLeft()).toBe(moved);
    expect(host.emit).toHaveBeenCalledWith('annotationChange', { id: 'n', patch: { offset: { dx: 100, dy: 50 } } });
  });

  it.each([
    ['modifiée', [note({ text: 'Autre' })]],
    ['supprimée', []],
  ])('annotations redonnées pendant un glisser : abandon si la sienne est %s', (_name, items) => {
    const { tool, host, overlay } = setup([note()]);
    tool.onPointerDown(pointer(...BUBBLE));
    tool.onPointerMove(pointer(300, 150));
    overlay.update({ items });
    tool.onItemsReplaced();
    tool.onPointerMove(pointer(310, 150));
    tool.onPointerUp(pointer(310, 150));
    expect(host.emit).not.toHaveBeenCalled();
    expect(tool.onPointerDown(pointer(...BUBBLE))).toBe(items.length > 0);
  });

  it('met en surbrillance, ouvre l’infobulle et choisit le curseur', () => {
    const { tool, host, overlay } = setup([zone(), note({ show: 'hover' })]);
    const highlight = jest.spyOn(overlay, 'setHighlighted');
    const cursorAt = (x: number, y: number) => {
      tool.onHover(pointer(x, y));
      return host.setCursor.mock.calls.at(-1)![0];
    };
    expect(cursorAt(...LABEL)).toBe('grab');
    expect(highlight).toHaveBeenLastCalledWith('z', true);
    expect(cursorAt(250, 300)).toBe('ew-resize');
    expect(cursorAt(300, 300)).toBe('crosshair');
    expect(cursorAt(450, 300)).toBe('crosshair');
    expect(cursorAt(50, 20)).toBeNull();
    expect(cursorAt(200, 100)).toBe('grab');
    expect((overlay.getLayout('n') as { bubble: unknown }).bubble).not.toBeNull();
    tool.onHover(null);
    expect((overlay.getLayout('n') as { bubble: unknown }).bubble).toBeNull();
  });
});
