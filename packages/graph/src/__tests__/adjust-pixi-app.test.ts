import {
  createEngine, installFrames, mockTextMetrics, sampleObservation, settle, MINUTE, T0,
} from './test-helpers/real-pixi-app';
import { Container, Graphics } from 'pixi.js';
import { buildAdjustModel, ReadingTypeEnum, type IProtocolItem, type IReading } from '@actograph/core';
import { GRAB_HOLD_MS } from '../interaction/constants';
import type { GraphToolHost, GraphToolId } from '../interaction/types';

jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({
  __esModule: true, default: () => [],
}));

interface Internals {
  toolset: {
    parts: {
      adjust: { host: GraphToolHost; overlay: { container: { visible: boolean } }; frozen: unknown };
      annotations: { getOpened(): string | null };
      controller: { syncPositions(): void };
    };
  };
  viewport: { x: number; y: number };
}

const finger = (clientX: number, clientY: number, extra: object = {}) => ({
  pointerId: 7, pointerType: 'touch', button: 0, buttons: 1, isPrimary: true, clientX, clientY, ...extra,
});
const mouse = (clientX: number, clientY: number, extra: object = {}) => ({
  pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, isPrimary: true, clientX, clientY, ...extra,
});
const touches = (...points: Array<[number, number]>) => ({
  touches: points.map(([clientX, clientY]) => ({ clientX, clientY })),
});

describe('PixiApp : Ajuster et infobulles', () => {
  let frames: ReturnType<typeof installFrames>;

  beforeEach(() => {
    frames = installFrames();
    mockTextMetrics();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    frames.uninstall();
    jest.restoreAllMocks();
  });

  async function setup(tool: GraphToolId) {
    const kit = createEngine();
    await kit.ready();
    const observation = sampleObservation();
    kit.engine.setData(observation);
    await settle(kit.engine.draw(), frames);
    for (let i = 0; i < 3; i += 1) kit.engine.zoomIn();
    const items = (observation.protocol as unknown as { _items: IProtocolItem[] })._items;
    kit.engine.setAdjustTargets(buildAdjustModel(observation.readings as IReading[], items));
    kit.engine.setTool(tool);
    frames.flush();
    const internals = kit.engine as unknown as Internals;
    const { host } = internals.toolset.parts.adjust;
    const events = Object.fromEntries(['adjustTap', 'adjustDrop'].map((name) => {
      const spy = jest.fn();
      kit.engine.events.on(name, spy);
      return [name, spy];
    })) as Record<'adjustTap' | 'adjustDrop', jest.Mock>;
    const position = () => ({ x: internals.viewport.x, y: internals.viewport.y });
    /** Point client d'un instant sur la ligne t1. */
    const at = (minute: number, name = 't1') => ({
      x: 10 + host.timeToX(T0 + minute * MINUTE)!, y: 5 + host.getRowAnchor('traits', name)!.y,
    });
    /** Poignée du changement t1 → t2, à la 20e minute. */
    const handle = { x: at(20).x, y: (at(20).y + at(20, 't2').y) / 2 };
    return { ...kit, internals, host, events, position, at, handle };
  }

  it('pendant un glisser, ni setData ni draw : seul le calque est redessiné', async () => {
    const { engine, fire, events, position, handle, app, host } = await setup('adjust');
    const setData = jest.spyOn(engine, 'setData');
    const draw = jest.spyOn(engine, 'draw');
    const before = position();
    fire('pointerdown', mouse(handle.x, handle.y));
    app.render.mockClear();
    for (let i = 1; i <= 10; i += 1) fire('pointermove', mouse(handle.x + 3 * i, handle.y));
    expect(app.render).not.toHaveBeenCalled();
    frames.flush();
    expect(app.render).toHaveBeenCalledTimes(1);
    fire('pointerup', mouse(handle.x + 30, handle.y, { buttons: 0 }));
    frames.flush();
    expect(setData).not.toHaveBeenCalled();
    expect(draw).not.toHaveBeenCalled();
    expect(position()).toEqual(before);
    expect(events.adjustDrop).toHaveBeenCalledTimes(1);
    const drop = events.adjustDrop.mock.calls[0][0];
    expect(drop).toMatchObject({ gesture: 'move-mark', id: 'id:4', categoryId: 'traits' });
    expect(Math.abs(drop.toMs - (T0 + 20 * MINUTE + 30 * host.msPerPixel()!))).toBeLessThanOrEqual(2);
  });

  it('donne les cibles à l’écran en coordonnées client, rien hors de l’outil', async () => {
    const { engine, handle } = await setup('adjust');
    const target = engine.getAdjustScreenTargets().find(({ id }) => id === 'id:4');
    expect(target).toMatchObject({ kind: 'mark', categoryId: 'traits', offered: true });
    expect(target!.x).toBeCloseTo(handle.x);
    expect(target!.y).toBeCloseTo(handle.y);
    engine.setTool('view');
    expect(engine.getAdjustScreenTargets()).toEqual([]);
  });

  it('au doigt, le graphe reste immobile pendant l’appui, puis la cible suit', async () => {
    const { fire, events, position, handle } = await setup('adjust');
    jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    const before = position();
    const move = (dx: number) => {
      fire('pointermove', finger(handle.x + dx, handle.y));
      fire('touchmove', touches([handle.x + dx, handle.y]));
    };
    fire('pointerdown', finger(handle.x, handle.y));
    fire('touchstart', touches([handle.x, handle.y]));
    move(8);
    expect(position()).toEqual(before);
    jest.advanceTimersByTime(GRAB_HOLD_MS);
    move(48);
    fire('pointerup', finger(handle.x + 48, handle.y, { buttons: 0 }));
    fire('touchend', touches());
    expect(position()).toEqual(before);
    expect(events.adjustDrop).toHaveBeenCalledTimes(1);
  });

  it('un balayage au doigt sur une cible déplace le graphe et rien d’autre', async () => {
    const { fire, events, position, handle } = await setup('adjust');
    const before = position();
    fire('pointerdown', finger(handle.x, handle.y));
    fire('touchstart', touches([handle.x, handle.y]));
    for (const dx of [-8, -20, -40]) {
      fire('pointermove', finger(handle.x + dx, handle.y));
      fire('touchmove', touches([handle.x + dx, handle.y]));
    }
    fire('pointerup', finger(handle.x - 40, handle.y, { buttons: 0 }));
    fire('touchend', touches());
    // L'appui est abandonné à −20 px : le graphe suit le doigt à partir de là.
    expect(position().x).toBeCloseTo(before.x - 20);
    Object.values(events).forEach((spy) => expect(spy).not.toHaveBeenCalled());
  });

  it('1 000 marques : une reprojection n’interroge pas Pixi pour chacune, une vue inchangée ne coûte rien', async () => {
    const { engine, internals } = await setup('adjust');
    const { adjust, controller } = internals.toolset.parts;
    const observation = sampleObservation();
    const items = (observation.protocol as unknown as { _items: IProtocolItem[] })._items;
    const start = { id: 1, type: ReadingTypeEnum.START, name: null, dateTime: new Date(T0) };
    const readings = [start, ...Array.from({ length: 1000 }, (_, i) => ({
      id: i + 10, type: ReadingTypeEnum.DATA, name: `t${1 + (i % 3)}`, dateTime: new Date(T0 + 3000 * (i + 1)),
    }))] as unknown as IReading[];
    engine.setAdjustTargets(buildAdjustModel(readings, items));

    const conversions = [jest.spyOn(Container.prototype, 'toGlobal'), jest.spyOn(Container.prototype, 'toLocal')];
    const draws = jest.spyOn(Graphics.prototype, 'clear');
    const anchors = jest.spyOn(adjust.host, 'getRowAnchor');
    internals.viewport.x += 5;
    controller.syncPositions();
    expect(engine.getAdjustScreenTargets().length).toBeGreaterThan(300);
    // La zone du tracé seulement, quel que soit le nombre de marques.
    expect(conversions.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBeLessThanOrEqual(20);
    expect(draws).toHaveBeenCalled();

    draws.mockClear();
    anchors.mockClear();
    controller.syncPositions();
    expect(draws).not.toHaveBeenCalled();
    expect(anchors).not.toHaveBeenCalled();
  });

  describe('aperçu relâché', () => {
    async function dropped() {
      const kit = await setup('adjust');
      const { fire, handle, internals } = kit;
      fire('pointerdown', mouse(handle.x, handle.y));
      fire('pointermove', mouse(handle.x + 30, handle.y));
      fire('pointerup', mouse(handle.x + 30, handle.y, { buttons: 0 }));
      const { adjust } = internals.toolset.parts;
      expect(adjust.frozen).not.toBeNull();
      return { ...kit, adjust };
    }

    it('survit aux nouvelles cibles et part au dessin suivant', async () => {
      const { engine, adjust } = await dropped();
      engine.setAdjustTargets({ marks: [], segments: [], categories: [] });
      expect(adjust.frozen).not.toBeNull();
      await settle(engine.draw(), frames);
      expect(adjust.frozen).toBeNull();
    });

    it.each<[string, (kit: Awaited<ReturnType<typeof dropped>>) => unknown]>([
      ['un redimensionnement', ({ engine, canvas }) => {
        canvas.getBoundingClientRect = () => ({ left: 10, top: 5, width: 700, height: 380, right: 710, bottom: 385 });
        const resize = (engine as unknown as { applyCanvasResizeFromDom(options: { present: boolean }): boolean })
          .applyCanvasResizeFromDom({ present: true });
        expect(resize).toBe(true);
      }],
      ['un changement de format de l’heure', ({ engine }) =>
        (engine as unknown as { presentTimeFormatChange(): unknown }).presentTimeFormatChange()],
      ['un export', ({ engine }) => settle(engine.exportAsSvg({ timeRange: 'full' }), frames)],
      ['un déplacement de la vue', ({ engine }) => engine.zoomIn()],
    ])('survit à %s : les données ne sont pas encore redessinées', async (_name, act) => {
      const kit = await dropped();
      await act(kit);
      frames.flush();
      expect(kit.adjust.frozen).not.toBeNull();
    });
  });

  it('en « view », les cibles sont invisibles et le graphe se déplace', async () => {
    const { fire, events, handle, at, position, internals } = await setup('view');
    expect(internals.toolset.parts.adjust.overlay.container.visible).toBe(false);
    const before = position();
    fire('pointerdown', mouse(handle.x, handle.y));
    fire('pointermove', mouse(handle.x - 25, handle.y));
    fire('pointerup', mouse(handle.x - 25, handle.y, { buttons: 0 }));
    expect(position().x).toBeCloseTo(before.x - 25);
    const point = at(10);
    fire('pointerdown', finger(point.x, point.y));
    fire('pointerup', finger(point.x, point.y, { buttons: 0 }));
    expect(events.adjustDrop).not.toHaveBeenCalled();
    expect(events.adjustTap).not.toHaveBeenCalled();
  });

  describe.each(['view', 'adjust'] as const)('infobulle en « %s »', (tool) => {
    const prepare = async () => {
      const kit = await setup(tool);
      kit.engine.setAnnotations([{
        id: 'a', kind: 'note', atMs: T0 + 10 * MINUTE, categoryId: 'traits', observableName: 't1',
        text: 'Bonjour', show: 'hover', offset: { dx: 0, dy: 60 }, shape: 'frame', color: 'yellow',
      }]);
      return { ...kit, pin: kit.at(10), opened: () => kit.internals.toolset.parts.annotations.getOpened() };
    };

    it('s’ouvre au survol de la pastille et se ferme à la sortie', async () => {
      const { fire, pin, opened } = await prepare();
      const hover = (x: number, y: number) => fire('pointermove', mouse(x, y, { buttons: 0 }));
      hover(pin.x + 5, pin.y);
      expect(opened()).toBe('a');
      hover(pin.x + 40, pin.y);
      expect(opened()).toBeNull();
      hover(pin.x, pin.y);
      fire('pointerleave', mouse(0, 0, { buttons: 0 }));
      expect(opened()).toBeNull();
    });

    it('un clic de souris sur la pastille laisse ouverte l’infobulle montrée par le survol', async () => {
      const { fire, pin, opened, events } = await prepare();
      fire('pointermove', mouse(pin.x, pin.y, { buttons: 0 }));
      for (let i = 0; i < 2; i += 1) {
        fire('pointerdown', mouse(pin.x, pin.y));
        fire('pointerup', mouse(pin.x, pin.y, { buttons: 0 }));
        expect(opened()).toBe('a');
      }
      Object.values(events).forEach((spy) => expect(spy).not.toHaveBeenCalled());
    });

    it('un toucher sur la pastille la bascule et n’émet rien d’autre', async () => {
      const { fire, pin, opened, events, engine } = await prepare();
      const tap = (x: number) => {
        fire('pointerdown', finger(x, pin.y));
        fire('pointerup', finger(x, pin.y, { buttons: 0 }));
      };
      tap(pin.x);
      expect(opened()).toBe('a');
      tap(pin.x);
      expect(opened()).toBeNull();
      Object.values(events).forEach((spy) => expect(spy).not.toHaveBeenCalled());
      tap(pin.x + 40);
      expect(events.adjustTap).toHaveBeenCalledTimes(tool === 'view' ? 0 : 1);
      tap(pin.x);
      engine.setTool('annotate');
      expect(opened()).toBeNull();
    });
  });
});
