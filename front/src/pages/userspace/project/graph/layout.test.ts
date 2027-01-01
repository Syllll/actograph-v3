import {
  axis,
  bounds,
  fitScale,
  headsFor,
  layout,
  markPaths,
  position,
  recordedName,
  segmentAt,
  shortLabels,
  type Heads,
} from './layout';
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
      {
        id: 'a',
        name: 'A',
        action: ProtocolItemActionEnum.Continuous,
        children: [{ id: 'x', name: 'X' }],
      },
    ] as ProjectChronicle['items'],
  }));
  const data = editProject(emptyProject('Test'), rows, {
    add: rows.map((o) => o.id),
  });
  return analyzeProject(data, rows);
}
it('keeps the civil day beyond midnight and skips stopwatch rows', () => {
  const view = fixture(2);
  expect(bounds(view.rows, 'clock')).toEqual({
    startMs: 86370000,
    endMs: 86430000,
  });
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
  const data = editProject(emptyProject('Test'), [source], {
    add: [source.id],
  });
  const view = analyzeProject(data, [source]);
  const [row] = view.rows;
  expect(view.protocol.categories.map((cat) => recordedName(row, row.segments[cat.key][0]))).toEqual([
    'X',
    'Y',
  ]);
});
it('gives each chronicle the height of its own graph, and nothing to a closed group', () => {
  const view = fixture(300);
  expect(layout(view, 'start', new Set([null]), titles, () => 100).blocks[0].rows).toHaveLength(0);
  const { rows } = layout(view, 'start', new Set(), titles, (row) => row.observationId * 10).blocks[0];
  expect(rows).toHaveLength(300);
  expect(rows[1].height - rows[0].height).toBe(10);
  expect(rows[2].y).toBe(rows[1].y + rows[1].height);
  expect(axis(360, { startMs: 500, endMs: 800 }, 94).ticks.length).toBeLessThan(6);
});
it('writes the time of the axis in hours and minutes, and says so', () => {
  const read = (startMs: number, endMs: number) => {
    const { ticks, unit } = axis(700, { startMs, endMs }, 100);
    return [ticks.map((tick) => tick.label).slice(0, 2).join(' '), unit];
  };
  expect(read(0, 600000)).toEqual(['00:00 00:02', 'Minute']);
  expect(read(0, 30000)).toEqual(['00:00:00 00:00:05', 'Second']);
  expect(read(0, 500)).toEqual(['00:00:00.000 00:00:00.100', 'Millisecond']);
  expect(read(-1800000, 9000000)).toEqual(['-00:30 00:00', 'Minute']);
});
it('draws the other codings of a session under their reference, on the same clock', () => {
  const sources = fixture(4).rows.map((r) => ({
    ...r.source,
    timeZone: 'UTC' as string | null,
  }));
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
  const scale = axis(336, { startMs: 0, endMs: 1000 }, 100);
  const at = (x: number) =>
    segmentAt(
      {
        ...row,
        segments: {
          k: [
            { start: 0, end: 200 },
            { start: 600, end: 1000 },
          ],
        },
      } as never,
      'k',
      'start',
      scale,
      x
    );
  expect([at(110), at(150), at(190), at(299)]).toEqual([0, 0, 1, 1]);
});
it('shortens names, never into duplicates inside a group', () => {
  const row = (id: number, name: string) => ({ observationId: id, source: { name } } as never);
  const names = (groups: Parameters<typeof shortLabels>[0]) => [...shortLabels(groups).values()];
  expect(
    names([
      {
        name: 'Avant le changement',
        rows: [row(1, 'Préparation, soignant A, avant'), row(2, 'Préparation, soignant B, avant')],
      },
      {
        name: 'Après le changement',
        rows: [row(3, 'Préparation, soignant A, après')],
      },
    ])
  ).toEqual(['Soignant A', 'Soignant B', 'Soignant A']);
  expect(
    names([
      {
        name: 'Avant',
        rows: [row(1, 'Poste 1, avant'), row(2, 'Poste 1, avant')],
      },
    ])
  ).toEqual(['Poste 1, avant', 'Poste 1, avant']);
  expect(names([{ name: null, rows: [row(1, 'Seule')] }])).toEqual(['Seule']);
});
it('has no title for a project without groups, on screen as in an exported image', () => {
  const view = fixture(2);
  const of = (heads?: Heads) =>
    layout(view, 'start', new Set(), titles, () => 100, undefined, heads).blocks[0];
  expect(of(headsFor(100))).toMatchObject({ y: 0, head: 0, rows: [{ y: 4, graphY: 34, height: 144 }, {}] });
  expect(of()).toMatchObject({ y: 10, head: 0, rows: [{ y: 14, graphY: 38, height: 138 }, {}] });
});
it('keeps the title of the groups in an exported image', () => {
  const view = fixture(2);
  const [group] = view.groups;
  const grouped = { ...view, groups: [{ ...group, key: 'b1', name: 'Matin' }] };
  expect(layout(grouped, 'start', new Set(), titles, () => 100).blocks[0]).toMatchObject({
    name: 'Matin',
    head: 26,
    rows: [{ y: 40 }, {}],
  });
});
it('tightens what surrounds the graphs only when they are small', () => {
  for (const printed of [false, true]) {
    expect(headsFor(60, { printed })).toEqual(headsFor(100, { printed }));
    const [small, own] = [headsFor(55, { printed }), headsFor(100, { printed })];
    expect(small.name + small.gap).toBeLessThan(own.name + own.gap);
  }
  // A name and its date stay on two lines of 18 px.
  expect(headsFor(30, { narrow: true }).name).toBeGreaterThanOrEqual(36);
});
it('finds the largest height that shows everything', () => {
  const sixDays = (n: number) => 6 * (n * 4 + 20);
  // As a search one by one would.
  for (let room = 700; room < 2700; room += 37) {
    const all = Array.from({ length: 15 }, (_, i) => 30 + 5 * i).filter((n) => sixDays(n) <= room);
    expect(fitScale(room, sixDays, 30)).toEqual(
      all.length ? { percent: Math.max(...all), fits: true } : { percent: 30, fits: false }
    );
  }
  const measured = jest.fn(sixDays);
  fitScale(1500, measured, 30);
  expect(measured.mock.calls.length).toBeLessThan(6);
});
it('points out moments without covering the axis, and hides the rest of the time', () => {
  const [row] = fixture(1).rows;
  const scale = axis(336, { startMs: 0, endMs: 1000 }, 100);
  const paths = (spans: { start: number; end: number }[], top = 20) =>
    markPaths(row, { category: 'k', color: '#123456', spans }, 'start', scale, {
      top,
      height: 50,
    });
  // Neighbours make one shape, what is outside the time shown is left out.
  expect(
    paths([
      { start: 500, end: 600 },
      { start: 600, end: 700 },
      { start: 2000, end: 3000 },
    ]).moments
  ).toBe('M200 20H240V70H200Z');
  expect(paths([{ start: 500, end: 500 }]).moments).toBe('M195 20H205V70H195Z');
  expect(paths([{ start: 500, end: 700 }]).rest).toBe('M111 20H200V70H101V31H111ZM240 20H300V70H240Z');
  expect(paths([{ start: 20, end: 1000 }]).rest).toBe('M101 31H104V70H101Z');
  expect(paths([])).toEqual({ moments: '', rest: 'M111 20H300V70H101V31H111Z' });
  // A frieze starts below the arrow.
  expect(paths([], 35).rest).toBe('M111 35H300V85H101V35H111Z');
});
