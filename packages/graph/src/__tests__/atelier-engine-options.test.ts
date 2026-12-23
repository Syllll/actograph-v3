jest.mock('pixi.js', () => {
  class MockEmitter {
    listeners = new Map<string, Array<(...payload: unknown[]) => void>>();
    calls: unknown[][] = [];
    on(event: string, fn: (...payload: unknown[]) => void) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
      return this;
    }
    off() { return this; }
    listenerCount(event: string) { return (this.listeners.get(event) ?? []).length; }
    emit(event: string, ...payload: unknown[]) {
      this.calls.push([event, ...payload]);
      (this.listeners.get(event) ?? []).forEach((fn) => fn(...payload));
      return true;
    }
    removeAllListeners() { return this; }
  }
  return { Application: class {}, Container: class {}, Graphics: class {}, EventEmitter: MockEmitter };
});

import { PixiApp } from '../pixi-app';
import type { PlotHit } from '../utils/plot-hit-test.utils';
import type { VerticalLineHit } from '../utils/vertical-line.utils';

const mouse = (clientX: number, clientY: number, extra: Record<string, unknown> = {}) => ({
  pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, clientX, clientY, ...extra,
});
const hit: PlotHit = { categoryId: 'c1', continuous: true, observableName: null, timeMs: 0, range: null };
const eventHit: VerticalLineHit = { categoryId: 'evt', observableName: 'Mariage', timeMs: 5, readingId: 3, readingTempId: null };

function setup() {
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
  jest.spyOn(app, 'hitTestAtClient').mockReturnValue(hit);
  const eventTest = jest.spyOn(app, 'hitTestEventAt').mockReturnValue(eventHit);
  (app as unknown as { setupZoomAndPan: () => void }).setupZoomAndPan();
  const fire = (event: string, payload: Record<string, unknown>) =>
    handlers.get(event)?.({ target: null, preventDefault: () => undefined, ...payload });
  const calls = (name: string) => (app.events as unknown as { calls: unknown[][] }).calls
    .filter(([event]) => event === name);
  return { app, fire, calls, eventTest };
}

afterEach(() => jest.restoreAllMocks());

describe('PixiApp : clic sur un événement', () => {
  it('sans écouteur `eventClick` : le clic reste un plotClick (écrans existants inchangés)', () => {
    const { fire, calls, eventTest } = setup();
    fire('pointerdown', mouse(50, 60));
    fire('pointerup', mouse(50, 60));
    expect(calls('plotClick')).toHaveLength(1);
    expect(eventTest).not.toHaveBeenCalled();
  });

  it('avec un écouteur : un clic sur un trait émet eventClick à la place', () => {
    const { app, fire, calls } = setup();
    const listener = jest.fn();
    app.events.on('eventClick', listener);
    fire('pointerdown', mouse(50, 60));
    fire('pointerup', mouse(50, 60));
    expect(listener).toHaveBeenCalledWith(eventHit, { clientX: 50, clientY: 60 });
    expect(calls('plotClick')).toHaveLength(0);
  });
});

describe('PixiApp : molette et vue', () => {
  function withData(app: PixiApp) {
    jest.spyOn(app, 'getDataTimeBounds').mockReturnValue({ start: new Date(0), end: new Date(1_000_000_000) });
    jest.spyOn(app, 'getTimeRange').mockReturnValue(null);
    Object.assign(app, {
      plot: { toLocal: (point: { x: number; y: number }) => point },
      xAxis: { getDateTimeFromPos: (x: number) => new Date(x * 1_000_000) },
    });
  }

  it('par défaut la molette grossit le dessin et marque la vue changée', () => {
    const { app, fire, calls } = setup();
    const transform = jest.spyOn(app as unknown as { setViewportTransform: (t: { scale: number }) => void }, 'setViewportTransform')
      .mockImplementation(function (this: PixiApp, next: { scale: number }) {
        (this as unknown as { zoomState: { scale: number } }).zoomState.scale = next.scale;
      });
    Object.assign(app, { viewport: { toLocal: (point: { x: number; y: number }) => point } });
    fire('wheel', { clientX: 500, clientY: 50, deltaY: -1 });
    expect(transform).toHaveBeenCalled();
    expect(app.isViewMoved()).toBe(true);
    expect(calls('viewMoved')).toEqual([['viewMoved', true]]);
    expect(calls('wheelTimeRange')).toHaveLength(0);
  });

  it('setWheelZoomsTimeRange : la molette demande une plage autour du pointeur, sans changer l’échelle', () => {
    const { app, fire, calls } = setup();
    withData(app);
    const transform = jest.spyOn(app as unknown as { setViewportTransform: () => void }, 'setViewportTransform');
    app.setWheelZoomsTimeRange(true);
    fire('wheel', { clientX: 500, clientY: 50, deltaY: -1 });
    expect(transform).not.toHaveBeenCalled();
    const [[, range]] = calls('wheelTimeRange') as Array<[string, { start: Date; end: Date }]>;
    expect(range.end.getTime() - range.start.getTime()).toBe(800_000_000);
    // L'instant pointé (500 000 000) garde sa place relative.
    expect(range.start.getTime()).toBe(100_000_000);
    expect(app.isViewMoved()).toBe(false);
  });
});
