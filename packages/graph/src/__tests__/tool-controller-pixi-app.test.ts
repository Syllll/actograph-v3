import {
  createEngine, installFrames, mockTextMetrics, sampleObservation, settle, MINUTE, T0,
} from './test-helpers/real-pixi-app';
import type { ToolController } from '../interaction/ToolController';
import type { GraphTool, GraphToolHost, GraphToolId } from '../interaction/types';
import { GRAPH_CANVAS_CURSOR_IDLE, GRAPH_CANVAS_CURSOR_PANNING } from '../utils/graph-cursor.constants';

jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({
  __esModule: true, default: () => [],
}));

interface Internals {
  toolset: {
    parts: {
      controller: ToolController;
      adjust: GraphTool & { host: GraphToolHost; setTargets(targets: unknown): void };
      annotate: GraphTool & { setKind(kind: string): void };
      annotations: {
        container: unknown; sync(): void; syncPositions(): void; update(change: object): void;
        getItem(id: string): unknown;
      };
      ghost: { container: unknown; sync(): void; syncPositions(): void; setReadings(readings: unknown): void };
      annotationSlot: { children: unknown[] };
      ghostSlot: { children: unknown[] };
      layer: unknown;
    };
    createParts(): Internals['toolset']['parts'];
  };
  overlayRoot: { children: unknown[] };
  friezeLabelOverlay: { container: unknown };
  axisLabelOverlay: { container: unknown };
  hoverLayer: { container: unknown; setSuppressed(value: boolean): void };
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

describe('PixiApp : outils du graphe', () => {
  let frames: ReturnType<typeof installFrames>;

  beforeEach(() => {
    frames = installFrames();
    mockTextMetrics();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    frames.uninstall();
    jest.restoreAllMocks();
  });

  async function setup(tool: GraphToolId = 'view') {
    const kit = createEngine();
    await kit.ready();
    kit.engine.setData(sampleObservation());
    await settle(kit.engine.draw(), frames);
    // Loin du cadrage : le graphe peut se déplacer dans tous les sens.
    kit.engine.zoomIn();
    kit.engine.zoomIn();
    kit.engine.zoomIn();
    kit.engine.setTool(tool);
    frames.flush();
    const internals = kit.engine as unknown as Internals;
    const position = () => ({ x: internals.viewport.x, y: internals.viewport.y });
    /** Un point de la catégorie en traits, en coordonnées client. */
    const host = internals.toolset.parts.adjust.host;
    const target = {
      x: 10 + host.timeToX(T0 + 10 * MINUTE)!,
      y: 5 + host.getRowAnchor('traits', 't1')!.y,
    };
    return { ...kit, internals, adjust: internals.toolset.parts.adjust, host, position, target };
  }

  describe('« view »', () => {
    it('n’ajoute aucun écouteur au canevas et laisse déplacement et curseur inchangés', async () => {
      const { engine, fire, listeners, windowListeners, position, target, canvas, captured } = await setup();
      expect(engine.getTool()).toBe('view');
      expect([...listeners.keys()].sort()).toEqual([
        'pointercancel', 'pointerdown', 'pointerleave', 'pointermove', 'pointerup', 'touchcancel',
        'touchend', 'touchmove', 'touchstart', 'webglcontextlost', 'webglcontextrestored', 'wheel',
      ]);
      const before = position();
      fire('pointerdown', mouse(target.x, target.y));
      expect(canvas.style.cursor).toBe(GRAPH_CANVAS_CURSOR_PANNING);
      fire('pointermove', mouse(target.x - 30, target.y));
      expect(position().x).toBeCloseTo(before.x - 30);
      fire('pointerup', mouse(target.x - 30, target.y, { buttons: 0 }));
      expect(canvas.style.cursor).toBe(GRAPH_CANVAS_CURSOR_IDLE);

      fire('pointerdown', mouse(target.x, target.y));
      fire('pointerup', mouse(target.x, target.y, { buttons: 0 }));
      expect(windowListeners.size).toBe(0);
      expect(captured.size).toBe(0);
      expect([...listeners.values()].every((list) => list.length === 1)).toBe(true);
    });

    it('un graphe non interactif n’écoute aucun geste, reste en consultation et affiche les annotations', async () => {
      const kit = createEngine({ interactive: false });
      kit.engine.setTool('adjust');
      await kit.ready();
      expect([...kit.listeners.keys()].sort()).toEqual(['webglcontextlost', 'webglcontextrestored']);
      expect(kit.engine.getTool()).toBe('view');
      kit.engine.setTool('annotate');
      expect(kit.engine.getTool()).toBe('view');
      const { annotations, annotationSlot } = (kit.engine as unknown as Internals).toolset.parts;
      const sync = jest.spyOn(annotations, 'sync');
      kit.engine.setData(sampleObservation());
      await settle(kit.engine.draw(), frames);
      expect(sync).toHaveBeenCalled();
      expect(annotationSlot.children).toEqual([annotations.container]);
    });
  });

  describe('gestes', () => {
    it('prise immédiate à la souris : le graphe ne bouge pas, ni survol, ni molette', async () => {
      const { fire, adjust, position, target, captured, internals, engine } = await setup('adjust');
      jest.spyOn(adjust, 'onPointerDown').mockReturnValue(true);
      const move = jest.spyOn(adjust, 'onPointerMove');
      const suppressed = jest.spyOn(internals.hoverLayer, 'setSuppressed');
      const before = position();
      fire('pointerdown', mouse(target.x, target.y));
      expect(captured.has(1)).toBe(true);
      expect(suppressed).toHaveBeenLastCalledWith(true);
      fire('pointermove', mouse(target.x + 40, target.y + 10));
      const zoom = engine.getZoomLevel();
      expect(fire('wheel', { clientX: target.x, clientY: target.y, deltaY: -1 }).preventDefault).toHaveBeenCalled();
      expect(engine.getZoomLevel()).toBe(zoom);
      expect(move).toHaveBeenCalledWith(expect.objectContaining({ x: target.x + 30, y: target.y + 5 }));
      expect(position()).toEqual(before);
      fire('pointerup', mouse(target.x, target.y, { buttons: 0 }));
      expect(captured.size).toBe(0);
      expect(suppressed).toHaveBeenLastCalledWith(false);
    });

    it('takeGesture au doigt : le déplacement commencé s’arrête sur les deux chemins', async () => {
      const { fire, host, adjust, position, target } = await setup('adjust');
      const up = jest.spyOn(adjust, 'onPointerUp');
      const start = position();
      fire('pointerdown', finger(target.x, target.y));
      fire('touchstart', touches([target.x, target.y]));
      fire('pointermove', finger(target.x - 3, target.y));
      fire('touchmove', touches([target.x - 3, target.y]));
      expect(position().x).toBeCloseTo(start.x - 3);

      expect(host.takeGesture(7)).toBe(true);
      const held = position();
      fire('pointermove', finger(target.x - 60, target.y));
      expect(fire('touchmove', touches([target.x - 60, target.y])).preventDefault).toHaveBeenCalled();
      expect(position()).toEqual(held);
      fire('pointerup', finger(target.x, target.y, { buttons: 0 }));
      fire('touchend', touches());
      expect(up).toHaveBeenCalledTimes(1);
      expect(host.takeGesture(7)).toBe(false);

      // Le geste suivant déplace de nouveau le graphe.
      fire('pointerdown', finger(target.x, target.y));
      fire('touchstart', touches([target.x, target.y]));
      fire('touchmove', touches([target.x - 20, target.y]));
      expect(position().x).toBeCloseTo(held.x - 20);
    });

    it('prise à l’appui au doigt : touchstart ne relance pas le déplacement', async () => {
      const { fire, adjust, position, target } = await setup('adjust');
      jest.spyOn(adjust, 'onPointerDown').mockReturnValue(true);
      const before = position();
      fire('pointerdown', finger(target.x, target.y));
      fire('touchstart', touches([target.x, target.y]));
      fire('touchmove', touches([target.x - 40, target.y]));
      expect(position()).toEqual(before);
    });

    it('second doigt : le geste est annulé et le pincement zoome', async () => {
      const { fire, host, adjust, engine, target, internals } = await setup('adjust');
      const cancel = jest.spyOn(adjust, 'onPointerCancel');
      const suppressed = jest.spyOn(internals.hoverLayer, 'setSuppressed');
      fire('pointerdown', finger(target.x, target.y));
      fire('touchstart', touches([target.x, target.y]));
      host.takeGesture(7);
      fire('pointerdown', finger(target.x + 100, target.y, { pointerId: 8, isPrimary: false }));
      fire('touchstart', touches([target.x, target.y], [target.x + 100, target.y]));
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(suppressed).toHaveBeenLastCalledWith(false);
      const before = engine.getZoomLevel();
      fire('touchmove', touches([target.x - 10, target.y], [target.x + 110, target.y]));
      expect(engine.getZoomLevel()).toBeCloseTo(before * 1.2);
    });

    it('Échap : le geste est annulé, le graphe ne repart pas', async () => {
      const { fire, pressKey, adjust, position, target } = await setup('adjust');
      jest.spyOn(adjust, 'onPointerDown').mockReturnValue(true);
      const cancel = jest.spyOn(adjust, 'onPointerCancel');
      const up = jest.spyOn(adjust, 'onPointerUp');
      const before = position();
      fire('pointerdown', mouse(target.x, target.y));
      pressKey('Escape');
      expect(cancel).toHaveBeenCalledTimes(1);
      fire('pointermove', mouse(target.x + 50, target.y));
      fire('pointerup', mouse(target.x, target.y, { buttons: 0 }));
      expect(position()).toEqual(before);
      expect(up).not.toHaveBeenCalled();
    });

    it('appui maintenu abandonné : le graphe suit le doigt sans saut, sur les deux chemins', async () => {
      const { fire, host, position, target } = await setup('adjust');
      const before = position();
      const move = (dx: number) => {
        fire('pointermove', finger(target.x + dx, target.y));
        fire('touchmove', touches([target.x + dx, target.y]));
      };
      fire('pointerdown', finger(target.x, target.y));
      fire('touchstart', touches([target.x, target.y]));
      host.holdGesture(7);
      move(-11);
      host.releaseHold(7);
      expect(position()).toEqual(before);
      move(-12);
      expect(position().x).toBeCloseTo(before.x - 1);
      fire('touchmove', touches([target.x - 15, target.y]));
      expect(position().x).toBeCloseTo(before.x - 4);
    });

    it('un geste d’outil ne commence pas pendant un export', async () => {
      const { fire, adjust, internals, captured, target, engine, base64 } = await setup('adjust');
      const down = jest.spyOn(adjust, 'onPointerDown').mockReturnValue(true);
      const during: unknown[] = [];
      base64.mockImplementation(async () => {
        fire('pointerdown', mouse(target.x, target.y));
        fire('pointerup', mouse(target.x, target.y, { buttons: 0 }));
        fire('pointerdown', finger(target.x, target.y));
        during.push(internals.toolset.parts.controller.isHeld(), captured.size);
        fire('pointerup', finger(target.x, target.y, { buttons: 0 }));
        return 'data:image/png;base64,AAAA';
      });
      await settle(engine.exportAsImage('png'), frames);
      expect(during).toEqual([false, 0]);
      expect(down).not.toHaveBeenCalled();
      fire('pointerdown', mouse(target.x, target.y));
      expect(down).toHaveBeenCalledTimes(1);
    });

    it('le curseur de l’outil l’emporte au repos et disparaît avec l’outil', async () => {
      const { engine, fire, adjust, host, canvas, target } = await setup('adjust');
      const hover = jest.spyOn(adjust, 'onHover').mockImplementation((pointer) => {
        host.setCursor(pointer ? 'ew-resize' : null);
      });
      fire('pointermove', mouse(target.x, target.y, { buttons: 0 }));
      expect(canvas.style.cursor).toBe('ew-resize');
      fire('pointerleave', mouse(0, 0, { buttons: 0 }));
      expect(hover).toHaveBeenLastCalledWith(null);
      host.setCursor('ew-resize');
      engine.setTool('view');
      expect(canvas.style.cursor).toBe(GRAPH_CANVAS_CURSOR_IDLE);
    });
  });

  describe('calques', () => {
    it('sont empilés sous le survol, le tracé d’origine tout en bas', async () => {
      const { internals } = await setup();
      const { overlayRoot, toolset: { parts: tools } } = internals;
      expect(tools.ghostSlot.children).toEqual([tools.ghost.container]);
      expect(tools.annotationSlot.children).toEqual([tools.annotations.container]);
      const expected = [
        tools.ghostSlot, internals.friezeLabelOverlay.container, internals.axisLabelOverlay.container,
        tools.annotationSlot, tools.layer, internals.hoverLayer.container,
      ];
      expect(overlayRoot.children).toHaveLength(expected.length);
      expected.forEach((container, index) => expect(overlayRoot.children[index]).toBe(container));
      expect(tools.adjust.host.overlayRoot).toBe(tools.layer);
    });

    it('sont synchronisés après un dessin et après une reprojection, avec l’outil actif seulement', async () => {
      const { engine, internals, fire, target } = await setup('adjust');
      const { adjust, annotate, annotations, ghost } = internals.toolset.parts;
      const active = [adjust, annotations, ghost];
      const syncs = active.map((layer) => jest.spyOn(layer, 'sync'));
      const positions = active.map((layer) => jest.spyOn(layer, 'syncPositions'));
      const inactive = [jest.spyOn(annotate, 'sync'), jest.spyOn(annotate, 'syncPositions')];

      await settle(engine.draw(), frames);
      syncs.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
      positions.forEach((spy) => spy.mockClear());

      fire('pointerdown', mouse(target.x, target.y));
      fire('pointermove', mouse(target.x - 10, target.y));
      fire('pointermove', mouse(target.x - 20, target.y));
      frames.flush();
      positions.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
      syncs.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
      inactive.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    });

    it('peuvent lire la scène dès le premier dessin', async () => {
      const kit = createEngine();
      await kit.ready();
      const { annotations, adjust } = (kit.engine as unknown as Internals).toolset.parts;
      expect(adjust.host.getPlotRect()).toBeNull();
      expect(adjust.host.timeToX(T0)).toBeNull();
      expect(adjust.host.getRowAnchor('traits')).toBeNull();
      expect(adjust.host.hitTestPlot(1, 1)).toBeNull();
      const seen: unknown[] = [];
      jest.spyOn(annotations, 'sync').mockImplementation(() => {
        seen.push(adjust.host.timeToX(T0), adjust.host.getRowAnchor('traits', 't1')?.y);
      });
      kit.engine.setData(sampleObservation());
      await settle(kit.engine.draw(), frames);
      expect(seen).toEqual([expect.any(Number), expect.any(Number)]);
    });
  });

  it('les réglages donnés avant init() sont appliqués et survivent à un setData', async () => {
    const kit = createEngine();
    const targets = { marks: [], segments: [], categories: [] };
    const item = {
      id: 'a', kind: 'note' as const, atMs: T0 + 10 * MINUTE, categoryId: 'traits', text: 'Note',
      show: 'always' as const, offset: { dx: 0, dy: -40 }, shape: 'frame' as const, color: 'yellow' as const,
    };
    kit.engine.setTool('annotate', { annotationKind: 'zone' });
    kit.engine.setAdjustTargets(targets);
    kit.engine.setAdjustOptions({});
    kit.engine.setAnnotations([item], { visible: false });
    kit.engine.setAnnotationsVisible(true);
    kit.engine.setGhostReadings([]);
    kit.engine.clearAdjustPreview();
    expect(kit.engine.getTool()).toBe('annotate');

    const { toolset } = kit.engine as unknown as Internals;
    const createParts = toolset.createParts.bind(toolset);
    const calls: Record<string, jest.SpyInstance> = {};
    toolset.createParts = () => {
      const parts = createParts();
      calls.kind = jest.spyOn(parts.annotate, 'setKind');
      calls.targets = jest.spyOn(parts.adjust, 'setTargets');
      calls.annotations = jest.spyOn(parts.annotations, 'update');
      calls.ghost = jest.spyOn(parts.ghost, 'setReadings');
      return parts;
    };
    await kit.ready();
    expect(kit.engine.getTool()).toBe('annotate');
    expect(calls.kind).toHaveBeenLastCalledWith('zone', {});
    expect(calls.targets).toHaveBeenLastCalledWith(targets);
    expect(calls.annotations.mock.calls).toEqual([[{ items: [item], visible: true, interactive: true }]]);
    expect(calls.ghost).toHaveBeenLastCalledWith([]);

    for (let i = 0; i < 2; i += 1) {
      kit.engine.setData(sampleObservation());
      await settle(kit.engine.draw(), frames);
    }
    expect(kit.engine.getTool()).toBe('annotate');
    expect(toolset.parts.annotations.getItem('a')).toEqual(item);
  });

  it('la destruction détruit les outils et l’API reste sans effet', async () => {
    const { engine, adjust, host, stage } = await setup('adjust');
    const destroy = jest.spyOn(adjust, 'destroy');
    const warn = jest.spyOn(console, 'warn');
    engine.destroy();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    expect(stage.children).toHaveLength(1);
    engine.setTool('annotate');
    engine.setAnnotations([]);
    engine.setGhostReadings(null);
    host.requestRender();
    expect(host.getPlotRect()).toBeNull();
    expect(host.takeGesture(1)).toBe(false);
  });

  describe('hôte', () => {
    it('convertit instants et abscisses dans les deux sens, après zoom et déplacement', async () => {
      const { host } = await setup();
      const x = host.timeToX(T0 + 7 * MINUTE)!;
      expect(Math.abs(host.xToTime(x)! - (T0 + 7 * MINUTE))).toBeLessThanOrEqual(1);
      const pixels = host.timeToX(T0 + 60 * MINUTE)! - host.timeToX(T0)!;
      expect(host.msPerPixel()).toBeCloseTo((60 * MINUTE) / pixels, 6);
      expect(host.timeToX(NaN)).toBeNull();
    });

    it('place une ligne selon le mode d’affichage de sa catégorie', async () => {
      const { host, engine } = await setup();
      const layout = engine.getRowLayout()!;
      const { plot } = layout;
      const row = (id: string) => {
        const extent = layout.rows.find((candidate) => candidate.categoryId === id)!;
        return { top: extent.top, bottom: extent.top + extent.height };
      };
      const near = (value: number) => expect.closeTo(value, 6);

      const traits = row('traits');
      const line = (traits.bottom - traits.top) / 3;
      const extent = { top: near(traits.top), bottom: near(traits.bottom), displayMode: 'normal' };
      expect(host.getRowAnchor('traits')).toEqual({ ...extent, y: near((traits.top + traits.bottom) / 2) });
      expect(host.getRowAnchor('traits', 't1')).toEqual({ ...extent, y: near(traits.top + line / 2) });
      expect(host.getRowAnchor('traits', 't3')).toEqual({ ...extent, y: near(traits.bottom - line / 2) });

      const frise = row('frise');
      const band = { top: near(frise.top), bottom: near(frise.bottom) };
      const middle = near((frise.top + frise.bottom) / 2);
      expect(host.getRowAnchor('frise')).toEqual({ ...band, y: middle, displayMode: 'frieze' });
      expect(host.getRowAnchor('frise', 'f2')).toEqual({ ...band, y: middle, displayMode: 'frieze' });

      const full = { y: near(plot.top), top: near(plot.top), bottom: near(plot.bottom) };
      expect(host.getRowAnchor('fond', 'b1')).toEqual({ ...full, displayMode: 'background' });
      expect(host.getRowAnchor('verticale')).toEqual({ ...full, displayMode: 'verticalLine' });
      // Arrière-plan posé sur une autre catégorie : sa zone est celle de sa cible.
      expect(host.getRowAnchor('fond-cible')).toEqual({ ...band, y: near(frise.top), displayMode: 'background' });
    });

    it('rend null pour une catégorie masquée ou inconnue et un observable absent', async () => {
      const { host } = await setup();
      expect(host.getRowAnchor('masquee')).toBeNull();
      expect(host.getRowAnchor('inconnue')).toBeNull();
      for (const id of ['traits', 'frise', 'fond', 'verticale']) {
        expect(host.getRowAnchor(id, 'absent')).toBeNull();
      }
    });

    it('garde les positions tant que la vue ne bouge pas, et les relit après un dessin', async () => {
      const { host, engine, internals } = await setup();
      const revision = host.getRevision();
      expect(host.getRevision()).toBe(revision);
      internals.viewport.x += 5;
      const moved = host.getRevision();
      expect(moved).not.toBe(revision);
      await settle(engine.draw(), frames);
      expect(host.getRevision()).not.toBe(moved);
    });

    it('suit un changement de protocole au dessin suivant', async () => {
      const { engine, host } = await setup();
      expect(host.getRowAnchor('traits', 't1')).not.toBeNull();
      const observation = sampleObservation();
      const items = (observation.protocol as unknown as { _items: Array<{ graphPreferences: object }> })._items;
      Object.assign(items[0].graphPreferences, { visible: false });
      engine.setData(observation);
      await settle(engine.draw(), frames);
      expect(host.getRowAnchor('traits', 't1')).toBeNull();
    });

    it('donne ligne sous un point, couleurs et taille de texte', async () => {
      const { host } = await setup();
      const anchor = host.getRowAnchor('traits', 't1')!;
      expect(host.hitTestPlot(host.timeToX(T0 + 10 * MINUTE)!, anchor.y)).toMatchObject({
        categoryId: 'traits', observableName: 't1', range: { startReadingId: 2 },
      });
      expect(host.getSeriesColor('traits', 't1')).toBe('#ff0000');
      expect(host.getSeriesColor('traits', 't2')).toBe('#112233');
      expect(host.getSeriesColor('traits')).toBe('#112233');
      expect(host.getFontSize()).toBe(12);
    });

    it('regroupe les demandes de rendu dans une image', async () => {
      const { host, app } = await setup();
      app.render.mockClear();
      host.requestRender();
      host.requestRender();
      expect(app.render).not.toHaveBeenCalled();
      frames.flush();
      expect(app.render).toHaveBeenCalledTimes(1);
    });
  });
});
