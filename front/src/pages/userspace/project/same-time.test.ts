import { editProject, emptyProject, type ProjectDuplicate, type ProjectSource } from '@actograph/core';
import { sameTimeBlocks, sameTimeLost, sameTimeRest, undoAnswer } from './same-time';

const pair = (sourceId: number, mergedId: number, kind: ProjectDuplicate['kind']) => ({ sourceId, mergedId, kind });
// 1, 2 and 3 are copies. 4 was recorded at the same time.
const pairs = [
  pair(1, 2, 'same'),
  pair(1, 3, 'same'),
  pair(2, 3, 'same'),
  pair(1, 4, 'overlap'),
  pair(2, 4, 'overlap'),
  pair(3, 4, 'overlap'),
];
const ids = [2, 4, 1, 3];

it('shows the copies together, then what the others share with them', () => {
  expect(sameTimeBlocks(ids, pairs)).toEqual([
    { ids: [2, 1, 3], links: [] },
    { ids: [4], links: [{ kind: 'overlap', ids: [2, 1, 3] }] },
  ]);
  // The direction of the relation is said from the chronicle shown below.
  expect(sameTimeBlocks([1, 2], [pair(1, 2, 'inside')])[1].links).toEqual([{ kind: 'contains', ids: [1] }]);
  expect(sameTimeBlocks([2, 1], [pair(1, 2, 'inside')])[1].links).toEqual([{ kind: 'inside', ids: [2] }]);
  expect(sameTimeBlocks([1, 2], [pair(1, 2, 'partial')])[1].links).toEqual([{ kind: 'contained', ids: [1] }]);
});

it('announces what is left to answer', () => {
  expect(sameTimeRest(ids, pairs, 'copy', [2, 3])).toEqual([4, 1]);
  expect(sameTimeRest(ids, pairs, 'copy', [1, 2, 3])).toEqual([]);
  expect(sameTimeRest(ids, pairs, 'separate', [1, 4])).toEqual(ids);
  expect(sameTimeRest(ids, pairs, 'separate', ids)).toEqual([]);
  expect(sameTimeRest(ids, pairs, 'session', [1, 2, 3], 1)).toEqual([4, 1]);
});

it('warns when readings would leave the project', () => {
  expect(sameTimeLost(ids, pairs, [2, 3])).toEqual([]);
  expect(sameTimeLost(ids, pairs, [4])).toEqual([4]);
  expect(sameTimeLost(ids, pairs, [1, 2, 3])).toEqual([1, 2, 3]);
  // All the readings of 1 are in 2, not the reverse.
  expect(sameTimeLost([1, 2], [pair(1, 2, 'inside')], [1])).toEqual([]);
  expect(sameTimeLost([1, 2], [pair(1, 2, 'inside')], [2])).toEqual([2]);
});

describe('taking an answer back', () => {
  const sources = [1, 2, 3, 4].map((id): ProjectSource => ({ id, name: 'C' + id, parcours: false, items: [] }));
  const before = editProject(emptyProject('P'), sources, {
    add: [3, 1, 2, 4],
    criteria: [{ id: 'g', name: 'G', values: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }],
    groupBy: 'g',
    assignments: [{ observationId: 1, values: { g: 'a' } }, { observationId: 2, values: { g: 'b' } }],
    separate: [3, 4],
  });
  it.each([
    { remove: [1, 4] },
    { separate: [1, 2, 3] },
    { session: { reference: 2, others: [1] } },
  ])('%j', (edit) => {
    const after = editProject(before, sources, edit);
    expect(after).not.toEqual(before);
    expect(editProject(after, sources, undoAnswer(before, after))).toEqual(before);
  });
  it('gives its other observers back to a removed reference', () => {
    const joined = editProject(before, sources, { session: { reference: 1, others: [2] } });
    const after = editProject(joined, sources, { remove: [1] });
    expect(editProject(after, sources, undoAnswer(joined, after))).toEqual(joined);
  });
});
