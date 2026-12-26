import { axis, bounds, layout, paths } from './layout';
import {
  emptyProject,
  analyzeProject,
  editProject,
  ProtocolItemActionEnum,
  type ProjectChronicle,
} from '@actograph/core';
function fixture(n: number) {
  const rows: ProjectChronicle[] = Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: String(i),
    parcours: false,
    status: 'ready',
    elapsed: 60000,
    startMs: Date.UTC(2026, 1, 1, 23, 59, 30),
    timeZone: i % 2 ? null : 'UTC',
    pauses: [],
    gaps: [],
    totalReadings: 3,
    itemIds: ['x'],
    periods: [[0, 0, 60000, 0]],
    items: [
      { id: 'a', name: 'A', action: ProtocolItemActionEnum.Continuous, children: [{ id: 'x', name: 'X' }] },
    ] as ProjectChronicle['items'],
  }));
  const data = editProject(emptyProject('Test'), rows, { add: rows.map((o) => o.id) });
  return analyzeProject(data, rows);
}
it('keeps the civil day beyond midnight and skips stopwatch rows', () => {
  const view = fixture(2);
  expect(bounds(view.rows, 'clock')).toEqual({ startMs: 86370000, endMs: 86430000 });
  const result = layout(view, { ...view.protocol.data.display, base: 'clock' }, new Set(), '');
  expect(result.blocks[0].rows.map((r) => r.bands.length)).toEqual([1]);
  expect(result.blocks[0].count).toBe(1);
});
it('collapses 300 rows without drawing segments and clips a zoomed band', () => {
  const view = fixture(300),
    display = view.protocol.data.display;
  expect(view.collapse).toBe(true);
  expect(layout(view, display, new Set([null]), '').blocks[0].rows).toHaveLength(0);
  const rows = layout(view, display, new Set(), '').blocks[0].rows;
  expect(rows).toHaveLength(300);
  const scale = axis(360, { startMs: 500, endMs: 800 });
  expect(paths(rows[0].row, rows[0].bands[0], display, scale).shapes[0].d).toContain('M94 40h242');
  expect(scale.ticks.length).toBeLessThan(6);
});
