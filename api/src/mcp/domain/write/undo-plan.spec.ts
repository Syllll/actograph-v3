import { sizeOf, wouldEmpty } from './emptying';
import { activePath, HistoryRow, planUndo } from './undo-plan';

/** `a` → `b` : une intervention ; un nombre en troisième : annule cette cible. */
function history(
  ...steps: Array<[string | null, string | null, number?]>
): HistoryRow[] {
  return steps.map(([before, after, undoTarget], index) => ({
    id: index + 1,
    kind:
      undoTarget !== undefined
        ? 'undo'
        : before === null
        ? 'create'
        : after === null
        ? 'delete'
        : 'modify',
    undoTarget: undoTarget ?? null,
    contentHashBefore: before,
    contentHashAfter: after,
    hasSnapshot: before !== null,
  }));
}
const path = (rows: HistoryRow[]) => activePath(rows).map(({ id }) => id);
const plan = (rows: HistoryRow[], current: string | null, target?: number) => {
  const result = planUndo(rows, current, target);
  return (
    result && {
      target: result.target.id,
      later: result.later.map(({ id }) => id),
      confirm: result.needsConfirmation,
    }
  );
};

describe('planUndo', () => {
  it('goes one step further back each time', () => {
    const rows = history(['0', 'a'], ['a', 'b']);
    expect(plan(rows, 'b')).toEqual({ target: 2, later: [], confirm: false });
    const once = history(['0', 'a'], ['a', 'b'], ['b', 'a', 2]);
    expect(path(once)).toEqual([3, 1]);
    expect(plan(once, 'a')).toEqual({ target: 1, later: [], confirm: false });
    const twice = [...once, ...history(['a', '0', 1])].map((row, i) => ({
      ...row,
      id: i + 1,
    }));
    expect(path(twice)).toEqual([4]);
    expect(plan(twice, '0')).toBeNull();
  });

  it('redoes through the id of the undo, however many times', () => {
    const rows = history(
      ['0', 'a'],
      ['a', 'b'],
      ['b', 'a', 2],
      ['a', 'b', 3],
      ['b', 'a', 2],
      ['a', 'a', 4],
    );
    expect(path(rows.slice(0, 4))).toEqual([4, 2, 1]);
    expect(path(rows.slice(0, 5))).toEqual([5, 1]);
    // Revenir avant la quatrième, c'est revenir juste après la troisième.
    expect(path(rows)).toEqual([6, 3, 1]);
  });

  it('lists what an older target would take along', () => {
    const rows = history(['0', 'a'], ['a', 'b'], ['b', 'c'], ['c', 'b', 3]);
    expect(plan(rows, 'b', 1)).toEqual({
      target: 1,
      later: [2],
      confirm: false,
    });
    expect(plan(rows, 'b', 3)).toBeNull();
    expect(plan(rows, 'b', 9)).toBeNull();
  });

  it('sees manual work after, and between, interventions', () => {
    const rows = history(['0', 'a'], ['a+hand', 'b']);
    expect(plan(rows, 'b')?.confirm).toBe(false);
    expect(plan(rows, 'b', 1)?.confirm).toBe(true);
    expect(plan(rows, 'b+hand')?.confirm).toBe(true);
    // Le travail manuel reste là quand la seconde est annulée.
    const undone = [...rows, ...history(['b', 'a+hand', 2])];
    undone[2] = { ...undone[2], id: 3 };
    expect(plan(undone, 'a+hand')).toEqual({
      target: 1,
      later: [],
      confirm: true,
    });
  });

  it('confirms the deletion of a chronicle, not the undo of its creation', () => {
    expect(plan(history([null, 'a']), 'a')?.confirm).toBe(false);
    const restored = history(['a', null], [null, 'a', 1]);
    expect(plan(restored, 'a', 2)?.confirm).toBe(true);
  });
});

describe('wouldEmpty', () => {
  const size = (readings: number, categories = 2) => ({ readings, categories });
  it.each([
    [size(60), size(30), false],
    [size(60), size(29), true],
    [size(60), size(60, 1), false],
    [size(60), size(60, 0), true],
    [size(0, 0), size(0, 0), false],
    [size(1), size(0), true],
  ])('%j → %j: %s', (baseline, after, expected) => {
    expect(wouldEmpty(baseline, after)).toBe(expected);
  });

  it('counts observations, not session markers', () => {
    const readings = ['start', 'data', 'data', 'stop'].map((type) => ({
      type,
      dateTime: '2026-12-01T10:00:00Z',
    }));
    const items = JSON.stringify([{ type: 'category' }, { type: 'category' }]);
    expect(sizeOf({ protocol: { items }, readings })).toEqual(size(2));
    expect(sizeOf({ protocol: { items: '{' }, readings: [] })).toEqual(
      size(0, 0),
    );
  });
});
