import {
  emptyArrangement,
  type ArrangeWords,
  type Arrangement,
  type ProjectCandidate,
} from '@actograph/core';
import {
  comparisonBack,
  count,
  detach,
  dropBox,
  followers,
  heirOf,
  inBox,
  join,
  keepApart,
  onto,
  openPairs,
  put,
  putInNewBox,
  rename,
  samePeriodPairs,
  takeOut,
  withFormerValues,
  withMembers,
  withProposal,
  withoutComparison,
} from './board';

const words: ArrangeWords = {
  locale: 'fr',
  text: (key, params) => key + (params?.n ?? ''),
};
const groups = (kind: Arrangement['kind'] = 'avant') =>
  emptyArrangement(kind, words);
const candidate = (
  id: number,
  startMs: number | null,
  elapsed = 60000
): ProjectCandidate => ({
  id,
  name: String(id),
  items: [{ name: 'Activity' }] as unknown as ProjectCandidate['items'],
  parcours: false,
  startMs,
  timeZone: startMs === null ? null : 'UTC',
  elapsed,
});

describe('gestures of the groups', () => {
  it('leaves the former groups unchanged, so that they can come back', () => {
    const before = put(groups(), [1, 2], 'b1');
    const kept = JSON.stringify(before);
    put(before, [1], 'b2');
    takeOut(before, 1);
    dropBox(before, 'b1');
    join(before, 1, 2);
    keepApart(before, 1, 2);
    rename(before, 'b1', 'x');
    expect(JSON.stringify(before)).toBe(kept);
  });

  it('moves the second observer with the counted chronicle', () => {
    const a = put(join(put(groups(), [1, 2], 'b1'), 1, 2), [1], 'b2');
    expect(inBox(a, 'b2')).toEqual([1, 2]);
    expect(put(a, [2], 'b1').place[2]).toBe('b2');
  });

  it('keeps the chronicles of a deleted group, without a group', () => {
    const a = dropBox(put(groups(), [1, 2], 'b1'), 'b1');
    expect(a.boxes.map((b) => b.id)).toEqual(['b2']);
    expect(inBox(a, '')).toEqual([1, 2]);
  });

  it('refuses a name already used, whatever its case', () => {
    expect(rename(groups(), 'b1', 'AFTER')).toBeNull();
    expect(rename(groups(), 'b1', 'Before')?.boxes[0].name).toBe('Before');
  });

  it('puts chronicles in a new group with a free name', () => {
    const a = putInNewBox(put(groups(), [1], 'b1'), words, [1]);
    expect(a.boxes).toHaveLength(3);
    expect(a.place[1]).toBe(a.boxes[2].id);
  });

  it('numbers a new group after the ones shown, even with other ids', () => {
    const a = groups('gens');
    const boxes = [
      { id: 'b3', name: 'Rue' },
      { id: 'b4', name: 'Gare' },
    ];
    expect(putInNewBox({ ...a, boxes }, words).boxes[2].name).toBe('personN3');
  });

  it('still counts a session once when its counted chronicle leaves', () => {
    const a = takeOut(
      join(join(put(groups(), [1, 2, 3], 'b1'), 1, 2), 1, 3),
      1
    );
    expect(a.place[1]).toBeUndefined();
    expect(followers(a, 2)).toEqual([3]);
    expect(a.second[2]).toBeUndefined();
  });

  it('asks again which chronicle counts when the chosen one moves', () => {
    const a = count(put(groups('duo'), [1, 2], 'b1'), 'b1', 1);
    expect(put(a, [1], '').counted).toEqual({});
    expect(put(a, [2], '').counted).toEqual({ b1: 1 });
  });
});

describe('chronicles of the same period', () => {
  const items = [
    candidate(1, 0),
    candidate(2, 1000),
    candidate(3, 600000),
    candidate(4, null),
  ];

  it('finds them only when dated and mostly together', () => {
    expect(samePeriodPairs(items)).toEqual([[1, 2]]);
  });

  it('asks until the user answers, whatever the answer', () => {
    const pairs = samePeriodPairs(items);
    const a = put(groups(), [1, 2], 'b1');
    expect(openPairs(a, pairs)).toEqual([[1, 2]]);
    expect(openPairs(keepApart(a, 2, 1), pairs)).toEqual([]);
    expect(openPairs(join(a, 1, 2), pairs)).toEqual([]);
    expect(openPairs(takeOut(a, 2), pairs)).toEqual([]);
  });

  it('does not ask again about a session the user separated', () => {
    const a = detach(join(put(groups(), [1, 2], 'b1'), 1, 2), 2);
    expect(a.second).toEqual({});
    expect(openPairs(a, [[1, 2]])).toEqual([]);
  });
});

describe('changes of the whole board', () => {
  const proposal = (place: Record<number, string>) => ({
    boxes: [
      { id: 'b1', name: 'Rue' },
      { id: 'b2', name: 'Gare' },
    ],
    place,
  });
  const renamed = (name: string) => rename(groups(), 'b1', name) as Arrangement;
  const nameOf = (a: Arrangement, id: number) =>
    a.boxes.find((b) => b.id === a.place[id])?.name;

  it('moves only the ticked chronicles and keeps the groups in use', () => {
    const before = put(groups(), [1, 2, 3], 'b1');
    const kept = before.boxes[0].name;
    const a = withProposal(before, proposal({ 1: 'b1', 2: 'b2' }), words);
    expect([1, 2, 3].map((id) => nameOf(a, id))).toEqual(['Rue', 'Gare', kept]);
    expect(before.place).toEqual({ 1: 'b1', 2: 'b1', 3: 'b1' });
    expect(new Set(a.boxes.map((b) => b.id)).size).toBe(a.boxes.length);
  });

  it('merges a group with the one that has the same name', () => {
    const before = put(renamed(' Rue '), [3], 'b1');
    const a = withProposal(before, proposal({ 1: 'b1' }), words);
    expect(a.place).toEqual({ 1: 'b1', 3: 'b1' });
  });

  it('deletes only the empty groups that have a default name', () => {
    const before = renamed('Marché');
    const a = withProposal(before, proposal({ 1: 'b1', 2: 'b2' }), words);
    expect(a.boxes.map((b) => b.name)).toEqual(['Marché', 'Rue', 'Gare']);
  });

  it('leaves a chronicle without an answer where it is', () => {
    const before = put(groups(), [1], 'b1');
    const a = withProposal(before, proposal({ 1: '', 2: '' }), words);
    expect(a.place).toEqual({ 1: 'b1', 2: '' });
  });

  it('moves the other observers with the counted chronicle', () => {
    const before = join(put(groups(), [1, 2], 'b1'), 1, 2);
    const a = withProposal(before, proposal({ 1: 'b2' }), words);
    expect([nameOf(a, 1), nameOf(a, 2)]).toEqual(['Gare', 'Gare']);
    expect(a.second).toEqual({ 2: 1 });
  });

  it('names the chronicle that counts once the counted one has left', () => {
    const a = join(join(put(groups(), [1, 2, 3], 'b1'), 1, 2), 1, 3);
    const heir = heirOf(a, 1);
    expect(heir).toBeDefined();
    const after = takeOut(a, 1);
    expect(after.second[heir as number]).toBeUndefined();
    expect(Object.values(after.second)).toEqual([heir]);
    expect(heirOf(a, 2)).toBeUndefined();
  });

  it('asks again which one counts when two observers lose the counted one', () => {
    const a = count(put(groups('duo'), [1, 2, 3], 'b1'), 'b1', 1);
    expect(heirOf(a, 1)).toBeUndefined();
    expect(takeOut(a, 1).counted['b1']).toBeUndefined();
    expect(takeOut(a, 2).counted['b1']).toBe(1);
  });

  it('starts another comparison with the same chronicles, none placed', () => {
    const from = keepApart(put(groups(), [1, 2], 'b1'), 1, 2);
    const a = withMembers(groups('gens'), from);
    expect(a.place).toEqual({ 1: '', 2: '' });
    expect(a.apart).toEqual([[1, 2]]);
  });

  it('keeps chronicles added or removed elsewhere meanwhile', () => {
    const before = put(groups(), [1, 2], 'b1');
    const after = put(before, [1], 'b2');
    const latest = put(takeOut(before, 2), [3], 'b1');
    expect(onto(after, before, latest).place).toEqual({ 1: 'b2', 3: 'b1' });
  });

  it('deletes a comparison, then puts it back as it was', () => {
    const place = (id: string) => ({
      id,
      name: id,
      values: [{ id: 'v', name: 'V' }],
    });
    const member = (observationId: number, values: Record<string, string>) => ({
      observationId,
      values,
      secondOf: null,
      bindings: [],
    });
    const p = {
      criteria: [place('c1'), place('c2')],
      groupBy: 'c1',
      members: [member(1, { c1: 'v', c2: 'v' }), member(2, { c1: 'v' })],
    };
    const { criteria, ungrouped } = withoutComparison(p, 'c1');
    expect(ungrouped).toBe('none');
    expect(criteria?.map((c) => c.id)).toEqual(['c2']);
    // Meanwhile, the second chronicle was removed.
    const latest = {
      criteria: criteria ?? [],
      ungrouped: 'none' as const,
      groupBy: null,
      members: [member(1, { c2: 'v' })],
    };
    expect(comparisonBack(latest, p, 'c1')).toEqual({
      criteria: p.criteria,
      groupBy: 'c1',
      ungrouped: null,
      assignments: [{ observationId: 1, values: { c1: 'v', c2: 'v' } }],
    });
    expect(
      comparisonBack({ ...latest, groupBy: 'c2' }, p, 'c1').groupBy
    ).toBeUndefined();
  });

  it('gives back the other groups of a chronicle put back', () => {
    const edit = withFormerValues(
      {
        groupBy: 'c1',
        add: [1],
        assignments: [{ observationId: 1, values: { c1: 'x' } }],
      },
      new Map([[1, { c1: 'old', c2: 'y', gone: 'z' }]]),
      {
        criteria: [
          { id: 'c2', name: 'Lieu', values: [{ id: 'y', name: 'Rue' }] },
        ],
      } as never
    );
    expect(edit.assignments?.[0].values).toEqual({ c1: 'x', c2: 'y' });
  });
});
