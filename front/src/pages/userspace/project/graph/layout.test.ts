import { axis, bounds, categoryVisible, layout, paths, recordedName, shortNames } from './layout';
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
it('identifies the recorded observable of each simultaneous category', () => {
  const source = fixture(1).rows[0].source;
  const first = source.items[0];
  source.items.push({
    ...first,
    id: 'b',
    name: 'B',
    children: [{ ...first.children![0], id: 'y', name: 'Y' }],
  });
  source.itemIds.push('y');
  source.periods.push([1, 0, 60000, 0]);
  const data = editProject(emptyProject('Test'), [source], { add: [source.id] });
  const view = analyzeProject(data, [source]);
  const [row] = view.rows;
  expect(view.protocol.categories.map((cat) => recordedName(row, row.segments[cat.key][0]))).toEqual([
    'X',
    'Y',
  ]);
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

it('opens on the first continuous category and the punctual ones, and respects a saved choice', () => {
  const view = fixture(2);
  const base = view.protocol.categories[0];
  const second = { ...base, key: 'second', kind: 'continuous' as const };
  const third = { ...base, key: 'third', kind: 'continuous' as const };
  const event = { ...base, key: 'event', kind: 'discrete' as const };
  const list = [base, second, third, event];
  const rows = view.rows.map((r) => ({ ...r, segments: { ...r.segments, third: [] } }));
  const shown = (display: typeof view.protocol.data.display) =>
    list.map((c) => categoryVisible({ rows, protocol: { categories: list } }, display, c));
  const display = { ...view.protocol.data.display, categories: {} };
  expect(shown(display)).toEqual([true, false, false, true]);
  const saved = {
    ...display,
    categories: {
      second: { visible: true, mode: 'frieze' as const },
      [base.key]: { visible: false, mode: 'frieze' as const },
    },
  };
  expect(shown(saved)).toEqual([false, true, false, true]);
  // A chronicle that has only a later category still shows something.
  const only = rows.map((r) => ({ ...r, segments: { third: [] } }));
  expect(
    list.map((c) => categoryVisible({ rows: only, protocol: { categories: list } }, display, c))
  ).toEqual([true, false, true, true]);
});
it('shortens names without the shared start or the value of the group, never into duplicates', () => {
  const row = (id: number, name: string) => ({ observationId: id, source: { name } }) as never;
  const names = (groups: Parameters<typeof shortNames>[0]) => [...shortNames(groups).values()];
  expect(
    names([
      { name: 'Avant', items: [row(1, 'Préparation, soignant A, avant'), row(2, 'Préparation, soignant B, avant')] },
      { name: 'Après', items: [row(3, 'Préparation, soignant A, après')] },
    ])
  ).toEqual(['Soignant A', 'Soignant B', 'Soignant A']);
  expect(
    names([{ name: 'Avant', items: [row(1, 'Poste 1, avant'), row(2, 'Poste 1, avant')] }])
  ).toEqual(['Poste 1, avant', 'Poste 1, avant']);
  expect(names([{ name: null, items: [row(1, 'Seule')] }])).toEqual(['Seule']);
});
