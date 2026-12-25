import { contentOf, survivalOf, wouldEmpty } from './emptying';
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

  it('confirms the deletion of a chronicle, except of a fresh creation', () => {
    const now = 1_000_000_000;
    const by = (clientName: string) => ({ clientName, now });
    const created = (createdAt: number, ...steps: any[]) =>
      history([null, 'a'], ...steps).map((row) => ({
        ...row,
        clientName: 'A',
        createdAt,
      }));
    const confirm = (rows: HistoryRow[], current: string, caller?: any) =>
      planUndo(rows, current, 1, caller)?.needsConfirmation;
    const fresh = created(now - 60_000);
    expect(confirm(fresh, 'a', by('A'))).toBe(false);
    expect(confirm(fresh, 'a')).toBe(true);
    expect(confirm(fresh, 'a', by('B'))).toBe(true);
    expect(confirm(fresh, 'a+hand', by('A'))).toBe(true);
    expect(confirm(created(now - 31 * 60_000), 'a', by('A'))).toBe(true);
    // Même si ce qui a suivi a été défait depuis.
    const worked = created(now - 60_000, ['a', 'b'], ['b', 'a', 2]);
    expect(confirm(worked, 'a', by('A'))).toBe(true);
    const restored = history(['a', null], [null, 'a', 1]);
    expect(plan(restored, 'a', 2)?.confirm).toBe(true);
  });
});

describe('wouldEmpty', () => {
  /** `Ab` : un relevé de A et un de b ; un point : supprimé ; #: commentaire. */
  const state = (names: string, protocol = 'Ab|cd|e') => ({
    protocol: {
      items: JSON.stringify(
        protocol.split('|').map((children, index) => ({
          type: 'category',
          id: `category-${index}`,
          children: [...children].map((name) => ({
            id: `id-${name.toLowerCase()}`,
            name,
          })),
        })),
      ),
    },
    readings: [...names].flatMap((name, id) =>
      name === '.'
        ? []
        : [{ id, type: 'data', name, dateTime: '2026-12-01T10:00:00Z' }],
    ),
  });
  const empties = (
    before: ReturnType<typeof state>,
    after: ReturnType<typeof state>,
  ) => {
    const baseline = contentOf(before);
    return wouldEmpty(
      survivalOf(baseline, baseline),
      survivalOf(baseline, contentOf(after)),
    );
  };

  it.each([
    ['half remains', 'AAAAAA', 'AAA...', false],
    ['less than half remains', 'AAAAAA', 'AA....', true],
    ['replaced by new readings', 'AAAAAA', '......AAAAAA', true],
    ['half turned into comments', 'AAAAAA', 'AAA###', false],
    ['most turned into comments', 'AAAAAA', 'AA####', true],
    ['most given to another observable', 'AAAAAA', 'AAbbbb', true],
    ['three observables of five', 'AAAAAAbcde', 'AAAAAAbcAA', false],
    ['two observables of five', 'AAAAAAbcde', 'AAAAAAbAAA', true],
    ['three readings corrected', 'Abc', 'bcA', false],
    ['two readings of three deleted', 'Abc', 'A..', true],
    ['the only reading deleted', 'A', '.', true],
    ['nothing before', '', '', false],
  ])('%s: %s → %s', (_, before, after, expected) => {
    expect(empties(state(before), state(after))).toBe(expected);
  });

  it('follows an observable renamed in the protocol', () => {
    expect(empties(state('AAAAAA'), state('aaaaaa', 'ab|cd|e'))).toBe(false);
  });

  it('needs one of the categories to remain', () => {
    const protocol = JSON.stringify([{ type: 'category', id: 'new' }]);
    const before = state('');
    expect(empties(before, state('', 'x'))).toBe(false);
    expect(
      empties(before, { protocol: { items: protocol }, readings: [] }),
    ).toBe(true);
  });

  it('leaves session markers and a damaged protocol out', () => {
    const readings = ['start', 'data', 'data', 'stop'].map((type, id) => ({
      id,
      type,
      dateTime: '2026-12-01T10:00:00Z',
    }));
    const content = contentOf({ protocol: { items: '{' }, readings });
    expect(content.readings.size).toBe(2);
    expect(content.categories.size).toBe(0);
  });
});
