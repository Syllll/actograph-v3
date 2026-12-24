import type { IObservation, IProtocol } from '@actograph/core';
import { feedGraph, type GraphFeedEngine } from '../export/feed';
import { buildLegendRows, buildLegendSvg } from '../export/legend';

const observable = (id: string, extra: object = {}) => ({ type: 'observable', id, name: id, ...extra });
const category = (name: string, children: object[], extra: object = {}) => ({
  type: 'category', id: name, name, action: 'continuous', children, ...extra,
});
const protocol = (...items: object[]) => ({ _items: items }) as unknown as IProtocol;

describe('shared legend', () => {
  it('lists the visible categories with the colours of the graph', () => {
    const rows = buildLegendRows(protocol(
      category('Posture', [
        observable('Debout'),
        observable('Assis', { graphPreferences: { color: '#00ff00' } }),
      ], { graphPreferences: { color: '#ff0000' } }),
      category('Cachée', [observable('Rien')], { graphPreferences: { visible: false } }),
    ));
    expect(rows).toEqual([
      { label: 'Posture', color: '#ff0000', isCategory: true },
      { label: '  Debout', color: '#ff0000' },
      { label: '  Assis', color: '#00ff00' },
    ]);
  });

  it('is empty without a protocol, and escapes names', () => {
    expect(buildLegendRows(null)).toEqual([]);
    expect(buildLegendRows(protocol())).toEqual([]);
    expect(buildLegendSvg([{ label: '</svg>', color: '"' }]).markup).toContain('&lt;/svg&gt;');
  });
});

describe('feedGraph', () => {
  const setup = () => {
    const calls: string[] = [];
    const step = (name: string) => jest.fn(() => { calls.push(name); return Promise.resolve(); });
    const engine = {
      setGraphRenderOptions: step('options'),
      setTimeRange: step('range'),
      setData: step('data'),
      setAxisStretch: step('stretch'),
      draw: step('draw'),
    };
    const feed = {
      observation: { readings: [{ dateTime: '2026-12-14T08:00:00Z' }] } as unknown as IObservation,
      renderOptions: {},
      timeRange: null,
      axisStretch: { x: 2 },
    };
    return { calls, engine, feed };
  };

  it('keeps the order the engine expects', async () => {
    const { calls, engine, feed } = setup();
    await feedGraph(engine as unknown as GraphFeedEngine, feed, {
      beforeData: () => calls.push('before'),
      afterData: () => calls.push('after'),
    });
    expect(calls).toEqual(['options', 'range', 'before', 'data', 'after', 'stretch', 'draw']);
    expect(engine.setData).toHaveBeenCalledWith({
      readings: [{ dateTime: new Date('2026-12-14T08:00:00Z') }],
    });
  });

  it('stops as soon as a newer request takes over', async () => {
    const { calls, engine, feed } = setup();
    let current = true;
    engine.setAxisStretch.mockImplementation(() => { current = false; return Promise.resolve(); });
    await feedGraph(engine as unknown as GraphFeedEngine, feed, { isCurrent: () => current });
    expect(calls).toEqual(['options', 'range', 'data']);
  });
});
