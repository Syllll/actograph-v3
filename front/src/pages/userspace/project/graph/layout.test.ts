import { axis, bounds, layout, position, recordedName, segmentAt, shortNames } from './layout';
import {
  emptyProject,
  analyzeProject,
  editProject,
  ProtocolItemActionEnum,
  type ProjectChronicle,
} from '@actograph/core';
const titles = { unset: '', left: '' };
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
  const result = layout(view, 'clock', new Set(), titles, () => 100);
  expect(result.blocks[0].rows.map((r) => r.row.observationId)).toEqual([1]);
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
it('gives each chronicle the height of its own graph, and nothing to a closed group', () => {
  const view = fixture(300);
  expect(view.collapse).toBe(true);
  expect(layout(view, 'start', new Set([null]), titles, () => 100).blocks[0].rows).toHaveLength(0);
  const { rows } = layout(view, 'start', new Set(), titles, (row) => row.observationId * 10).blocks[0];
  expect(rows).toHaveLength(300);
  expect(rows[1].height - rows[0].height).toBe(10);
  expect(rows[2].y).toBe(rows[1].y + rows[1].height);
  expect(axis(360, { startMs: 500, endMs: 800 }, 94).ticks.length).toBeLessThan(6);
});
it('draws the other codings of a session under their reference, on the same clock', () => {
  const sources = fixture(4).rows.map((r) => ({ ...r.source, timeZone: 'UTC' as string | null }));
  sources[3].startMs! += 5000;
  const data = editProject(emptyProject('Test'), sources, {
    add: sources.map((o) => o.id),
    session: { reference: 2, others: [4] },
  });
  const view = analyzeProject(data, sources);
  const [block] = layout(view, 'start', new Set(), titles, () => 100).blocks;
  expect(block.count).toBe(3);
  expect(block.rows.map((r) => r.row.observationId)).toEqual([1, 2, 4, 3]);
  expect(position(block.rows[2].row, 'start', 0)).toBe(5000);
  expect(position(block.rows[2].row, 'clock', 0)).toBe(86375000);
});
it('still draws a coding whose reference is not finished', () => {
  const sources = fixture(3).rows.map((r) => ({ ...r.source }));
  sources[0].status = 'empty';
  const data = editProject(emptyProject('Test'), sources, {
    add: sources.map((o) => o.id),
    session: { reference: 1, others: [2] },
  });
  const { blocks } = layout(analyzeProject(data, sources), 'start', new Set(), titles, () => 100);
  expect(blocks.map((b) => b.rows.map((r) => r.row.observationId))).toEqual([[3], [2]]);
  expect(blocks[1].rows[0].reference).toBe('0');
});
it('finds the segment under the pointer, or the nearest one', () => {
  const [row] = fixture(1).rows;
  const scale = axis(324, { startMs: 0, endMs: 1000 }, 100);
  const at = (x: number) =>
    segmentAt(
      { ...row, segments: { k: [{ start: 0, end: 200 }, { start: 600, end: 1000 }] } } as never,
      'k',
      'start',
      scale,
      x
    );
  expect([at(110), at(150), at(190), at(299)]).toEqual([0, 0, 1, 1]);
});
it('shortens names without the shared start or the value of the group, never into duplicates', () => {
  const row = (id: number, name: string) => ({ observationId: id, source: { name } }) as never;
  const names = (groups: Parameters<typeof shortNames>[0]) => [...shortNames(groups).values()];
  expect(
    names([
      { name: 'Avant', rows: [row(1, 'Préparation, soignant A, avant'), row(2, 'Préparation, soignant B, avant')] },
      { name: 'Après', rows: [row(3, 'Préparation, soignant A, après')] },
    ])
  ).toEqual(['Soignant A', 'Soignant B', 'Soignant A']);
  expect(
    names([{ name: 'Avant', rows: [row(1, 'Poste 1, avant'), row(2, 'Poste 1, avant')] }])
  ).toEqual(['Poste 1, avant', 'Poste 1, avant']);
  expect(names([{ name: null, rows: [row(1, 'Seule')] }])).toEqual(['Seule']);
});
