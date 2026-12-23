jest.mock('pixi.js', () => {
  class MockEmitter {
    listeners = new Map<string, Array<(payload: unknown) => void>>();
    emitted: Array<[string, unknown]> = [];
    calls: unknown[][] = [];
    on(event: string, fn: (payload: unknown) => void) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
      return this;
    }
    off() { return this; }
    emit(event: string, payload: unknown, ...rest: unknown[]) {
      this.emitted.push([event, payload]);
      this.calls.push([event, payload, ...rest]);
      (this.listeners.get(event) ?? []).forEach((fn) => fn(payload));
      return true;
    }
    removeAllListeners() { return this; }
  }
  return { Application: class {}, Container: class {}, Graphics: class {}, EventEmitter: MockEmitter };
});

import { PixiApp } from '../pixi-app';
import { PlotClickTracker, PLOT_CLICK_MAX_MOVE_PX } from '../utils/plot-click.utils';
import {
  GRAPH_CANVAS_CURSOR_IDLE,
  GRAPH_CANVAS_CURSOR_PLOT_ACTION,
} from '../utils/graph-cursor.constants';
import type { PlotHit } from '../utils/plot-hit-test.utils';

const mouse = (clientX: number, clientY: number, extra: Record<string, unknown> = {}) => ({
  pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, clientX, clientY, ...extra,
});

describe('PlotClickTracker', () => {
  it('reports a simple click', () => {
    const tracker = new PlotClickTracker();
    tracker.down(mouse(10, 10));
    tracker.move(mouse(11, 12));
    expect(tracker.up(mouse(11, 12))).toEqual({ clientX: 11, clientY: 12 });
  });

  it('rejects the end of a drag, a secondary button and a pinch', () => {
    const tracker = new PlotClickTracker();
    tracker.down(mouse(10, 10));
    tracker.move(mouse(10 + PLOT_CLICK_MAX_MOVE_PX + 1, 10));
    expect(tracker.up(mouse(10, 10))).toBeNull();

    tracker.down(mouse(10, 10, { button: 2 }));
    expect(tracker.up(mouse(10, 10, { button: 2 }))).toBeNull();

    const touch = { pointerType: 'touch', clientX: 5, clientY: 5 };
    tracker.down({ ...touch, pointerId: 7, isPrimary: true });
    tracker.down({ ...touch, pointerId: 8, isPrimary: false });
    expect(tracker.up({ ...touch, pointerId: 7 })).toBeNull();

    tracker.down(mouse(10, 10));
    tracker.cancel();
    expect(tracker.up(mouse(10, 10))).toBeNull();
  });
});

describe('PixiApp plotClick', () => {
  const hit: PlotHit = {
    categoryId: 'c1', continuous: true, observableName: null, timeMs: 0, range: null,
  };

  function setup(hitResult: PlotHit | null = hit) {
    const app = new PixiApp();
    const handlers = new Map<string, (evt: unknown) => void>();
    const canvas = {
      style: { cursor: '', touchAction: '' },
      addEventListener: (event: string, fn: (evt: unknown) => void) => handlers.set(event, fn),
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
    };
    const hover = { clear: jest.fn(), dismiss: jest.fn(), syncDismissWithPointer: jest.fn() };
    Object.assign((app as unknown as { app: object }).app, { canvas });
    Object.assign(app, { viewCanvas: canvas, hoverLayer: hover, isInitialized: true });
    const hitTest = jest.spyOn(app, 'hitTestAtClient').mockReturnValue(hitResult);
    jest.spyOn(app as unknown as { setViewportTransform: () => void }, 'setViewportTransform')
      .mockImplementation(() => undefined);
    (app as unknown as { setupZoomAndPan: () => void }).setupZoomAndPan();
    const fire = (event: string, payload: Record<string, unknown>) =>
      handlers.get(event)?.({ target: null, preventDefault: () => undefined, ...payload });
    const emitted = () =>
      (app.events as unknown as { emitted: Array<[string, unknown]> }).emitted
        .filter(([event]) => event === 'plotClick');
    return { app, canvas, fire, emitted, hitTest };
  }

  it('emits plotClick on a simple click, even without a listener', () => {
    const { fire, emitted } = setup();
    fire('pointerdown', mouse(50, 60));
    fire('pointerup', mouse(51, 60));
    expect(emitted()).toEqual([['plotClick', hit]]);
  });

  it('passes the click position after the hit, for a host that anchors an editor', () => {
    const { app, fire } = setup();
    fire('pointerdown', mouse(50, 60));
    fire('pointerup', mouse(51, 60));
    const calls = (app.events as unknown as { calls: unknown[][] }).calls
      .filter(([event]) => event === 'plotClick');
    expect(calls).toEqual([['plotClick', hit, { clientX: 51, clientY: 60 }]]);
  });

  it('does not emit at the end of a pan or a pinch, nor outside the plot', () => {
    const { fire, emitted } = setup();
    fire('pointerdown', mouse(50, 60));
    fire('pointermove', mouse(80, 60));
    fire('pointerup', mouse(80, 60));
    fire('pointerdown', { ...mouse(50, 60), pointerType: 'touch' });
    fire('touchstart', { touches: [{ clientX: 50, clientY: 60 }, { clientX: 90, clientY: 60 }] });
    fire('pointerup', { ...mouse(50, 60), pointerType: 'touch' });
    expect(emitted()).toEqual([]);

    const outside = setup(null);
    outside.fire('pointerdown', mouse(50, 60));
    outside.fire('pointerup', mouse(50, 60));
    expect(outside.emitted()).toEqual([]);
  });

  it('keeps the idle cursor by default and shows a pointer only when the host enables it', () => {
    const { app, canvas, fire, hitTest } = setup();
    fire('pointermove', mouse(50, 60));
    expect(canvas.style.cursor).toBe(GRAPH_CANVAS_CURSOR_IDLE);
    expect(hitTest).not.toHaveBeenCalled();

    app.setPlotInteraction(true);
    fire('pointermove', mouse(50, 60));
    expect(canvas.style.cursor).toBe(GRAPH_CANVAS_CURSOR_PLOT_ACTION);

    app.setPlotInteraction(false);
    expect(canvas.style.cursor).toBe(GRAPH_CANVAS_CURSOR_IDLE);
    expect(app.isPlotInteractionEnabled()).toBe(false);
  });

  it('hit-tests nothing before a coherent scene is committed', () => {
    const app = new PixiApp();
    expect(app.hitTestPlotPoint({ x: 1, y: 1 })).toBeNull();
    expect(app.hitTestAtClient(1, 1)).toBeNull();
  });
});
