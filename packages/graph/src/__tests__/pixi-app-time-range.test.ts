jest.mock('pixi.js', () => {
  class MockEmitter {
    emitted: Array<[string, unknown]> = [];
    on() { return this; }
    off() { return this; }
    emit(event: string, payload: unknown) {
      this.emitted.push([event, payload]);
      return true;
    }
  }
  return { Application: class {}, Container: class {}, Graphics: class {}, EventEmitter: MockEmitter };
});

import { PixiApp } from '../pixi-app';

type Range = { start: Date; end: Date } | null;

function fakeXAxis(settle: { pending: boolean } = { pending: false }) {
  let range: Range = null;
  return {
    /** Fin d'un geste : le pas maintenu laissait-il trop peu de libellés ? */
    consumeTimeRangeSettle: jest.fn(() => {
      const pending = settle.pending;
      settle.pending = false;
      return pending;
    }),
    setVisibleTimeRange: jest.fn((next: { start: string; end: string } | null) => {
      range = next ? { start: new Date(next.start), end: new Date(next.end) } : null;
      return range;
    }),
    getVisibleTimeRange: () => range,
    getDataTimeBounds: () => ({ start: new Date('2024-01-01T00:00:00Z'), end: new Date('2024-12-31T00:00:00Z') }),
  };
}

describe('PixiApp time range API', () => {
  it('keeps a range requested before init and reports no range yet', async () => {
    const app = new PixiApp();
    await expect(app.setTimeRange({ start: '2024-02-01T00:00:00Z', end: '2024-03-01T00:00:00Z' }))
      .resolves.toBeNull();
    expect(app.getTimeRange()).toBeNull();
    expect(app.getDataTimeBounds()).toBeNull();
    expect((app as unknown as { pendingTimeRange: unknown }).pendingTimeRange).toEqual({
      start: '2024-02-01T00:00:00Z', end: '2024-03-01T00:00:00Z',
    });
  });

  it('emits timeRange on change and redraws only when the effective range changes', async () => {
    const app = new PixiApp();
    const xAxis = fakeXAxis();
    const draw = jest.spyOn(app, 'draw').mockResolvedValue(undefined);
    Object.assign(app, { xAxis, isInitialized: true, lastObservation: {} });

    const range = { start: '2024-02-01T00:00:00Z', end: '2024-03-01T00:00:00Z' };
    await expect(app.setTimeRange(range)).resolves.toEqual({
      start: new Date(range.start), end: new Date(range.end),
    });
    expect(draw).toHaveBeenCalledTimes(1);
    await app.setTimeRange(range);
    expect(draw).toHaveBeenCalledTimes(1);

    await expect(app.setTimeRange(null)).resolves.toBeNull();
    expect(draw).toHaveBeenCalledTimes(2);
    const emitted = (app.events as unknown as { emitted: Array<[string, unknown]> }).emitted;
    expect(emitted.map(([event]) => event)).toEqual(['timeRange', 'timeRange']);
    expect(emitted[1]?.[1]).toBeNull();
    expect(app.getDataTimeBounds()?.start.toISOString()).toBe('2024-01-01T00:00:00.000Z');
  });

  it('pendant un geste, passe le drapeau à l’axe ; au relâchement, redessine seulement un axe trop pauvre', async () => {
    const app = new PixiApp();
    const settle = { pending: false };
    const xAxis = fakeXAxis(settle);
    const draw = jest.spyOn(app, 'draw').mockResolvedValue(undefined);
    Object.assign(app, { xAxis, isInitialized: true, lastObservation: {} });
    const range = { start: '2024-02-01T00:00:00Z', end: '2024-03-01T00:00:00Z' };

    await app.setTimeRange(range, { interactive: true });
    expect(xAxis.setVisibleTimeRange).toHaveBeenLastCalledWith(range, { interactive: true });
    expect(xAxis.consumeTimeRangeSettle).not.toHaveBeenCalled();
    expect(draw).toHaveBeenCalledTimes(1);

    // Relâchement sur la même plage : l'axe reste celui du geste, aucun dessin de plus.
    await app.setTimeRange(range);
    expect(xAxis.setVisibleTimeRange).toHaveBeenLastCalledWith(range, { interactive: false });
    expect(draw).toHaveBeenCalledTimes(1);

    // Relâchement sur la même plage, pas maintenu trop large pour elle : un dessin.
    settle.pending = true;
    await app.setTimeRange(range);
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('does not redraw when asked not to', async () => {
    const app = new PixiApp();
    const draw = jest.spyOn(app, 'draw').mockResolvedValue(undefined);
    Object.assign(app, { xAxis: fakeXAxis(), isInitialized: true, lastObservation: {} });
    await app.setTimeRange({ start: '2024-02-01T00:00:00Z', end: '2024-03-01T00:00:00Z' }, { redraw: false });
    expect(draw).not.toHaveBeenCalled();
    expect(app.getTimeRange()).not.toBeNull();
  });

  it('rebuilds the world when the axis unit or origin changes', () => {
    const app = new PixiApp();
    const xAxis = { ...fakeXAxis(), setGraphRenderOptions: jest.fn() };
    const stub = { setGraphRenderOptions: jest.fn(), setFontSize: jest.fn(), setLayoutOptions: jest.fn() };
    Object.assign(app, { xAxis, yAxis: stub, dataArea: stub, hoverLayer: stub,
      isInitialized: true, lastObservation: {} });
    const scheduleDraw = jest.spyOn(app as unknown as { scheduleDraw: () => void }, 'scheduleDraw')
      .mockImplementation(() => undefined);

    app.setGraphRenderOptions({ graphAxisUnit: 'auto' });
    expect(scheduleDraw).not.toHaveBeenCalled();
    app.setGraphRenderOptions({ graphAxisUnit: 'year' });
    expect(scheduleDraw).toHaveBeenCalledTimes(1);
    app.setGraphRenderOptions({ graphAxisOrigin: '2006-01-01' });
    expect(scheduleDraw).toHaveBeenCalledTimes(2);
    expect(xAxis.setGraphRenderOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ graphAxisUnit: 'year', graphAxisOrigin: '2006-01-01' }));
  });
});
