/** Zones qui couvrent plusieurs lignes : `rows`. */
import { ProtocolItemTypeEnum } from '../../enums';
import type { IProtocolItem } from '../../types';
import {
  addAnnotation, annotationsToTable, coveredRows, followObservableChange, followReadingMove, mergeAnnotations,
  missingCoveredRows, readAnnotations, reconcileAnnotationRows, resolveAnnotationsForGraph, updateAnnotation, writeAnnotations,
  type AnnotationRow, type AnnotationsState,
} from '../../annotations';

const category = (id: string, name: string, observables: string[]): IProtocolItem => ({
  id, name, type: ProtocolItemTypeEnum.Category,
  children: observables.map((observable, i) => ({ id: `${id}-${i}`, name: observable, type: ProtocolItemTypeEnum.Observable })),
});
const PROTOCOL = [
  category('c1', 'Lieu', ['Salon', 'Cuisine']), category('c2', 'Posture', ['Assis', 'Debout']), category('c3', 'Outil', ['Pince']),
];
const LIEU: AnnotationRow = { categoryId: 'c1', category: 'Lieu' };
const DEBOUT: AnnotationRow = { categoryId: 'c2', category: 'Posture', observableId: 'c2-1', observable: 'Debout' };
const zone = (patch: Record<string, unknown> = {}) =>
  ({ id: 'z', kind: 'zone', at: 1000, to: 2000, text: 'Zone', row: LIEU, ...patch });
const state = (...items: unknown[]): AnnotationsState => readAnnotations({ annotations: { v: 1, items } });
const rowsOf = (item: unknown, protocol = PROTOCOL) => resolveAnnotationsForGraph(state(item), protocol)[0]?.rows;

describe('covered rows', () => {
  it('covers the whole category without rows, even when the row names an observable', () => {
    expect(rowsOf(zone())).toEqual([{ categoryId: 'c1' }]);
    expect(rowsOf(zone({ row: DEBOUT }))).toEqual([{ categoryId: 'c2' }]);
  });

  it('covers whole categories and single observables', () => {
    expect(rowsOf(zone({ rows: [LIEU, DEBOUT] }))).toEqual([{ categoryId: 'c1' }, { categoryId: 'c2', observableName: 'Debout' }]);
  });

  it('gives a free height to an arrow with an offset, never to a band', () => {
    const offset = { dx: 0, dy: 12 };
    expect(rowsOf(zone({ shape: 'arrow', offset }))).toBeUndefined();
    expect(rowsOf(zone({ shape: 'arrow' }))).toEqual([{ categoryId: 'c1' }]);
    expect(rowsOf(zone({ shape: 'band', offset }))).toEqual([{ categoryId: 'c1' }]);
    expect(rowsOf(zone({ row: undefined, y: 0.5 }))).toBeUndefined();
  });

  it('stays while one covered category exists, and keeps the others in the file', () => {
    const covering = state(zone({ rows: [LIEU, DEBOUT] }));
    expect(resolveAnnotationsForGraph(covering, PROTOCOL.slice(1))[0]).toMatchObject({
      categoryId: 'c2', rows: [{ categoryId: 'c2', observableName: 'Debout' }],
    });
    expect(resolveAnnotationsForGraph(covering, PROTOCOL.slice(2))).toEqual([]);
    expect(reconcileAnnotationRows(covering, PROTOCOL.slice(1)).state.items[0]!.rows).toEqual([LIEU, DEBOUT]);
  });

  it('falls back to the category when only the observable is gone, without a duplicate', () => {
    const rows = [{ category: 'Posture', observable: 'Accroupi' }, { category: 'Posture' }];
    expect(rowsOf(zone({ rows }))).toEqual([{ categoryId: 'c2' }]);
  });

  it('does not grow to the whole category when one of its observables is deleted', () => {
    const covering = state(zone({ rows: [{ category: 'Posture', observable: 'Accroupi' }, DEBOUT, { category: 'Son' }] }));
    expect(resolveAnnotationsForGraph(covering, PROTOCOL)[0]!.rows).toEqual([{ categoryId: 'c2', observableName: 'Debout' }]);
    expect(missingCoveredRows(covering.items[0]!, PROTOCOL).map(({ category, observable }) => observable ?? category))
      .toEqual(['Accroupi', 'Son']);
  });

  it('ignores what it does not understand and writes it back', () => {
    const item = zone({ rows: [{ name: '?' }, DEBOUT, 3] });
    expect(rowsOf(item)).toEqual([{ categoryId: 'c2', observableName: 'Debout' }]);
    expect(rowsOf(zone({ rows: 'all' }))).toEqual([{ categoryId: 'c1' }]);
    expect(writeAnnotations(reconcileAnnotationRows(state(item), PROTOCOL).state).items).toEqual([item]);
  });

  it('finds the rows again by name after a file, and follows a rename', () => {
    const file = zone({ row: { category: 'Lieu' }, rows: [{ category: 'Lieu' }, { category: 'Posture', observable: 'Debout' }] });
    const found = reconcileAnnotationRows(state(file), PROTOCOL).state;
    expect(found.items[0]).toMatchObject({ row: LIEU, rows: [LIEU, DEBOUT] });
    const renamed = [PROTOCOL[0]!, { ...PROTOCOL[1]!, name: 'Position' }];
    expect(reconcileAnnotationRows(found, renamed).state.items[0]!.rows![1]).toEqual({ ...DEBOUT, category: 'Position' });
    expect(reconcileAnnotationRows(found, PROTOCOL).changed).toBe(false);
  });
});

describe('writing covered rows', () => {
  const updated = (item: unknown, patch: Record<string, unknown>) => {
    const result = updateAnnotation(state(item), 'z', patch);
    if (!result.ok) throw new Error(result.error);
    return result.state.items[0]!;
  };

  it('keeps `row` on the first covered row, for the versions that only read it', () => {
    const added = addAnnotation(state(), { kind: 'zone', at: 1, to: 2, text: 'a', rows: [DEBOUT, LIEU] });
    expect(added.ok && added.state.items[0]).toMatchObject({ row: DEBOUT, rows: [DEBOUT, LIEU] });
  });

  it('keeps both ends of a list that is too long', () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ category: 'Lieu', observable: `o${i}` }));
    const added = addAnnotation(state(), { kind: 'zone', at: 1, to: 2, text: 'a', rows });
    const saved = (added.ok && added.state.items[0]!.rows) || [];
    expect([saved.length, saved[0]!.observable, saved[199]!.observable]).toEqual([200, 'o0', 'o249']);
  });

  it('leaves its free height for the height of the rows', () => {
    const next = updated(zone({ shape: 'arrow', offset: { dx: 0, dy: 9 } }), { rows: [LIEU] });
    expect(next).not.toHaveProperty('offset');
    expect(next.rows).toEqual([LIEU]);
  });

  it('replaces the covered rows when only `row` is given', () => {
    const next = updated(zone({ rows: [LIEU, DEBOUT] }), { row: DEBOUT });
    expect(next).not.toHaveProperty('rows');
    expect(coveredRows(next)).toEqual([{ categoryId: 'c2', category: 'Posture' }]);
    expect(updated(zone({ rows: [LIEU, DEBOUT] }), { text: 'b' }).rows).toEqual([LIEU, DEBOUT]);
  });
});

it('follows the readings of every covered category, not a change of observable', () => {
  const covering = state(zone({ row: DEBOUT, rows: [DEBOUT, LIEU] }));
  expect(followReadingMove(covering, { categoryId: 'c1', fromMs: 2000, toMs: 2500 }).state.items[0]!.to).toBe(2500);
  expect(followReadingMove(covering, { categoryId: 'c3', fromMs: 2000, toMs: 2500 }).changed).toBe(false);
  const change = { categoryId: 'c2', from: 'Debout', to: 'Assis', startMs: 0, endMs: null };
  expect(followObservableChange(covering, change).changed).toBe(false);
});

it('gives merged rows the identifiers of the merged protocol', () => {
  const itemIds = new Map([['c1', 'm1'], ['c2', 'm2']]);
  const merged = mergeAnnotations([{ state: state(zone({ rows: [LIEU, DEBOUT] })), itemIds }]);
  expect(merged.items[0]!.rows).toEqual([
    { categoryId: 'm1', category: 'Lieu' }, { categoryId: 'm2', category: 'Posture', observable: 'Debout' },
  ]);
});

it('lists every covered category in the table', () => {
  const [, line] = annotationsToTable(state(zone({ rows: [LIEU, DEBOUT] })), { formatTime: String });
  expect(line!.slice(3, 5)).toEqual(['Lieu, Posture', 'Debout']);
});
