jest.mock('pixi.js', () => {
  class MockDisplayObject {
    eventMode = 'auto';
    visible = true;
    alpha = 1;
    x = 0;
    y = 0;
    rotation = 0;
    children: unknown[] = [];
    scale = { set: jest.fn() };
    addChild(child: unknown) {
      this.children.push(child);
      return child;
    }
    destroy() {}
    clear() { return this; }
    closePath() { return this; }
    fill() { return this; }
    setStrokeStyle() { return this; }
    moveTo() { return this; }
    lineTo() { return this; }
    stroke() { return this; }
    getLocalBounds() { return { width: 10, height: 10 }; }
  }
  class MockEmitter {
    private listeners = new Map<string, Array<(...args: unknown[]) => void>>();
    on(event: string, fn: (...args: unknown[]) => void) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
      return this;
    }
    off(event: string, fn: (...args: unknown[]) => void) {
      this.listeners.set(event, (this.listeners.get(event) ?? []).filter((l) => l !== fn));
      return this;
    }
    emit(event: string, ...args: unknown[]) {
      (this.listeners.get(event) ?? []).forEach((fn) => fn(...args));
      return true;
    }
    listenerCount(event: string) { return (this.listeners.get(event) ?? []).length; }
    removeAllListeners() { this.listeners.clear(); return this; }
  }
  return {
    Application: class {},
    Container: MockDisplayObject,
    Graphics: MockDisplayObject,
    EventEmitter: MockEmitter,
  };
});

import { Application } from 'pixi.js';
import { DisplayModeEnum, ProtocolItemActionEnum, ProtocolItemTypeEnum, type IProtocolItem } from '@actograph/core';
import { YAxis } from '../pixi-app/axis/y-axis';
import { PixiApp } from '../pixi-app';
import type { GraphRowLayout } from '../types/row-layout';

function observable(name: string): IProtocolItem {
  return { id: `obs-${name}`, name, type: ProtocolItemTypeEnum.Observable };
}

function category(
  id: string,
  children: IProtocolItem[],
  options: { group?: string; mode?: DisplayModeEnum } = {},
): IProtocolItem {
  return {
    id,
    name: `Catégorie ${id}`,
    type: ProtocolItemTypeEnum.Category,
    action: ProtocolItemActionEnum.Continuous,
    meta: options.group ? { group: options.group } : {},
    graphPreferences: options.mode ? { displayMode: options.mode } : {},
    children,
  };
}

function drawnAxis(items: IProtocolItem[], options?: Parameters<YAxis['setLayoutOptions']>[0]) {
  const axis = new YAxis({ screen: { width: 800, height: 600 } } as Application);
  if (options) axis.setLayoutOptions(options);
  axis.setProtocol({ items });
  axis.beginPaint();
  axis.draw();
  axis.commitPaint();
  return axis;
}

describe('YAxis.getRowExtents', () => {
  it('est vide avant le premier dessin', () => {
    const axis = new YAxis({ screen: { width: 800, height: 600 } } as Application);
    axis.setProtocol({ items: [category('a', [observable('A1')])] });
    expect(axis.getRowExtents()).toEqual([]);
  });

  it('donne une ligne par catégorie, de haut en bas, alignée sur les positions dessinées', () => {
    // Disposition historique (voir y-axis-groups-frieze.test.ts) :
    // A1 35, A2 65, frise b centrée 130 (40 de haut), C1 165, C2 195, C3 225.
    const axis = drawnAxis([
      category('a', [observable('A1'), observable('A2')]),
      category('b', [observable('B1')], { mode: DisplayModeEnum.Frieze }),
      category('c', [observable('C1'), observable('C2'), observable('C3')]),
    ]);
    expect(axis.getRowExtents()).toEqual([
      { kind: 'category', categoryId: 'a', top: 20, height: 60, displayMode: DisplayModeEnum.Normal },
      { kind: 'category', categoryId: 'b', top: 110, height: 40, displayMode: DisplayModeEnum.Frieze },
      { kind: 'category', categoryId: 'c', top: 150, height: 90, displayMode: DisplayModeEnum.Normal },
    ]);
    const frieze = axis.getFriezeInfo('b')!;
    expect(frieze.endY).toBe(110);
    expect(frieze.startY).toBe(150);
  });

  it('omet les catégories masquées, en arrière-plan ou en trait vertical', () => {
    const hidden = category('h', [observable('H1')]);
    hidden.graphPreferences = { visible: false } as IProtocolItem['graphPreferences'];
    const axis = drawnAxis([
      category('a', [observable('A1')]),
      hidden,
      category('bg', [observable('BG1')], { mode: DisplayModeEnum.Background }),
      category('c', [observable('C1')]),
    ]);
    expect(axis.getRowExtents().map((row) => row.categoryId)).toEqual(['a', 'c']);
  });

  it('place les titres de groupe dans leur bandeau, au-dessus de leurs catégories', () => {
    const axis = drawnAxis([
      category('a', [observable('A1')], { group: 'Emploi' }),
      category('b', [observable('B1')], { group: 'Emploi', mode: DisplayModeEnum.Frieze }),
      category('c', [observable('C1')], { group: 'Formation' }),
    ], { categoryGroups: [{ name: 'Emploi', showTitle: true }, { name: 'Formation', showTitle: true }] });
    const rows = axis.getRowExtents();
    expect(rows.map((row) => [row.kind, row.groupName, row.categoryId])).toEqual([
      ['group-title', 'Emploi', undefined],
      ['category', 'Emploi', 'a'],
      ['category', 'Emploi', 'b'],
      ['group-title', 'Formation', undefined],
      ['category', 'Formation', 'c'],
    ]);
    const titles = axis.getGroupTitles();
    expect(rows[0].top + rows[0].height / 2).toBeCloseTo(titles.find((t) => t.name === 'Emploi')!.pos);
    expect(rows[0].height).toBe(22);
    expect(axis.getGroupTitleTop('Emploi')).toBe(rows[0].top);
    expect(axis.getGroupTitleTop('Absent')).toBeNull();
    expect(rows[0].displayMode).toBeNull();
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].top).toBeGreaterThanOrEqual(rows[i - 1].top + rows[i - 1].height - 1e-9);
    }
  });

  it('suit la hauteur des frises réglée', () => {
    const axis = drawnAxis([category('b', [observable('B1')], { mode: DisplayModeEnum.Frieze })],
      { friezeHeight: 26 });
    expect(axis.getRowExtents()[0].height).toBe(26);
  });
});

/** Moteur avec une transformation affine monde → écran : y' = y * scaleY + offsetY. */
function engineWithTransform(rows: ReturnType<YAxis['getRowExtents']>, transform = { scaleY: 1, offsetY: 0 }) {
  const engine = new PixiApp();
  const toGlobal = (p: { x: number; y: number }) => ({ x: p.x, y: p.y * transform.scaleY + transform.offsetY });
  Object.assign(engine, {
    isInitialized: true,
    hasCommittedWorld: true,
    overlayRoot: { toLocal: (p: unknown) => p },
    yAxis: {
      getRowExtents: () => rows,
      getAxisStart: () => ({ x: 100, y: 300 }),
      getAxisEnd: () => ({ x: 100, y: 20 }),
      toGlobal,
    },
    xAxis: { getAxisEnd: () => ({ x: 700, y: 300 }), toGlobal },
  });
  return engine;
}

describe('PixiApp.getRowLayout', () => {
  const rows = [
    { kind: 'group-title' as const, groupName: 'Emploi', top: 20, height: 22, displayMode: null },
    { kind: 'category' as const, categoryId: 'a', groupName: 'Emploi', top: 42, height: 40,
      displayMode: DisplayModeEnum.Frieze },
  ];

  it('est null avant le premier dessin réussi', () => {
    const engine = engineWithTransform(rows);
    Object.assign(engine, { hasCommittedWorld: false });
    expect(engine.getRowLayout()).toBeNull();
    expect(new PixiApp().getRowLayout()).toBeNull();
  });

  it('convertit les lignes et la zone du tracé en pixels écran (zoom et déplacement)', () => {
    const engine = engineWithTransform(rows, { scaleY: 2, offsetY: -30 });
    expect(engine.getRowLayout()).toEqual<GraphRowLayout>({
      plot: { left: 100, right: 700, top: 10, bottom: 570 },
      rows: [
        { kind: 'group-title', groupName: 'Emploi', top: 10, height: 44, displayMode: null },
        { kind: 'category', categoryId: 'a', groupName: 'Emploi', top: 54, height: 80,
          displayMode: DisplayModeEnum.Frieze },
      ],
    });
  });
});

describe('PixiApp : événement layout', () => {
  let frames: Array<() => void>;
  beforeEach(() => {
    frames = [];
    (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = (cb: () => void) => {
      frames.push(cb);
      return frames.length;
    };
    (globalThis as unknown as { cancelAnimationFrame: unknown }).cancelAnimationFrame = jest.fn();
  });
  afterEach(() => {
    delete (globalThis as unknown as { requestAnimationFrame?: unknown }).requestAnimationFrame;
    delete (globalThis as unknown as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;
  });

  function viewportEngine() {
    const engine = engineWithTransform([
      { kind: 'category', categoryId: 'a', top: 40, height: 30, displayMode: DisplayModeEnum.Normal },
    ]);
    Object.assign(engine, {
      worldBounds: { width: 800, height: 400 },
      app: { screen: { width: 800, height: 400 } },
      graphRenderOptions: { xAxisFontSize: 12, yAxisFontSize: 12, xAxisLabelOrientation: 45 },
      viewport: { scale: { set: jest.fn() }, x: 0, y: 0 },
      hoverLayer: { clear: jest.fn() },
      updateWorldTransforms: jest.fn(),
      refreshAxisLabelOverlay: jest.fn(),
      updateTimeScale: jest.fn(),
    });
    (engine as unknown as { xAxis: Record<string, unknown> }).xAxis.getStableBottomMargin = () => 0;
    const internal = engine as unknown as {
      setViewportTransform(t: { scale?: number; x?: number; y?: number }, o?: unknown): void;
    };
    return {
      engine,
      events: engine.events,
      destroy: () => engine.destroy(),
      setViewportTransform: internal.setViewportTransform.bind(engine),
    };
  }

  it('ne programme rien sans écouteur', () => {
    const engine = viewportEngine();
    engine.setViewportTransform({ x: 0, y: -10 }, { emitZoom: false, skipRender: true, skipLabelRefresh: true });
    expect(frames).toHaveLength(0);
  });

  it('émet une fois par image pendant un déplacement, avec la disposition courante', () => {
    const engine = viewportEngine();
    const listener = jest.fn();
    engine.events.on('layout', listener);
    // Un déplacement : plusieurs transformations dans la même image.
    engine.setViewportTransform({ x: 0, y: -5 }, { emitZoom: false, skipRender: true, skipLabelRefresh: true });
    engine.setViewportTransform({ x: 0, y: -10 }, { emitZoom: false, skipRender: true, skipLabelRefresh: true });
    expect(frames).toHaveLength(1);
    frames.shift()!();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].rows[0].categoryId).toBe('a');
    // Image suivante : nouvelle émission.
    engine.setViewportTransform({ x: 0, y: -15 }, { emitZoom: false, skipRender: true, skipLabelRefresh: true });
    expect(frames).toHaveLength(1);
    frames.shift()!();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("n'émet pas pendant un export, et la destruction annule l'émission en attente", () => {
    const engine = viewportEngine();
    const listener = jest.fn();
    engine.events.on('layout', listener);
    Object.assign(engine.engine, { exportInProgress: true });
    engine.setViewportTransform({ x: 0, y: -5 }, { emitZoom: false, skipRender: true, skipLabelRefresh: true });
    frames.shift()!();
    expect(listener).not.toHaveBeenCalled();
    Object.assign(engine.engine, { exportInProgress: false });
    engine.setViewportTransform({ x: 0, y: -5 }, { emitZoom: false, skipRender: true, skipLabelRefresh: true });
    expect(frames).toHaveLength(1);
    engine.destroy();
    expect(globalThis.cancelAnimationFrame).toHaveBeenCalled();
  });
});
