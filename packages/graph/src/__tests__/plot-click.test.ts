jest.mock('pixi.js', () => ({
  Application: class {}, Container: class {}, Graphics: class {}, EventEmitter: class {},
}));

import { PixiApp } from '../pixi-app';
import { PlotClickTracker, PLOT_CLICK_MAX_MOVE_PX } from '../utils/plot-click.utils';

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

describe('PixiApp hit-test', () => {
  it('hit-tests nothing before a coherent scene is committed', () => {
    const app = new PixiApp();
    expect(app.hitTestPlotPoint({ x: 1, y: 1 })).toBeNull();
    expect(app.hitTestAtClient(1, 1)).toBeNull();
  });
});
