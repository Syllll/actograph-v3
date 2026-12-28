import { ProtocolItemTypeEnum } from '../../enums';
import type { IProtocolItem } from '../../types';
import {
  addAnnotation,
  ANNOTATION_TEXT_MAX_LENGTH,
  ANNOTATIONS_MAX_ITEMS,
  annotationsToTable,
  followObservableChange,
  followReadingMove,
  generateAnnotationId,
  mergeAnnotations,
  readAnnotations,
  reconcileAnnotationRows,
  removeAnnotation,
  resolveAnnotationsForGraph,
  shiftAnnotations,
  updateAnnotation,
  writeAnnotations,
  type AnnotationDraft,
  type AnnotationItem,
  type AnnotationsResult,
  type AnnotationsState,
} from '../../annotations';

const note = (patch: Record<string, unknown> = {}): AnnotationItem => ({
  id: 'a_1',
  kind: 'note',
  at: 1000,
  text: 'Note',
  ...patch,
});
const zone = (patch: Record<string, unknown> = {}): AnnotationItem =>
  note({ id: 'a_z', kind: 'zone', at: 1000, to: 2000, ...patch });
const state = (items: unknown[] = [], container: Record<string, unknown> = {}): AnnotationsState =>
  readAnnotations({ annotations: { v: 1, visible: true, items, ...container } });
const row = { categoryId: 'c1', category: 'Lieu', observableId: 'o1', observable: 'Salon' };

const unwrap = (result: AnnotationsResult): AnnotationsState => {
  if (!result.ok) throw new Error(result.error);
  return result.state;
};

function protocol(categoryName = 'Lieu', categoryId = 'c1', observableName = 'Salon', observableId = 'o1'): IProtocolItem[] {
  return [
    {
      id: categoryId,
      name: categoryName,
      type: ProtocolItemTypeEnum.Category,
      children: [{ id: observableId, name: observableName, type: ProtocolItemTypeEnum.Observable }],
    },
  ];
}

const EMPTY = {
  v: 1, visible: true, items: [], summary: '', legend: { shapes: {}, colors: {} },
  opaque: [], extra: {}, readOnly: false,
};

describe('readAnnotations / writeAnnotations', () => {
  it.each([
    undefined,
    null,
    'texte',
    42,
    [],
    {},
    { annotations: null },
    { annotations: 'x' },
    { annotations: [] },
    { annotations: { items: 'x', v: 'x', visible: 'x' } },
  ])('gives the empty state for %p', (meta) => {
    expect(readAnnotations(meta)).toEqual(EMPTY);
  });

  it('keeps unknown fields, kinds and container keys through a round trip', () => {
    const file = {
      v: 1,
      visible: false,
      future: { a: 1 },
      items: [
        note({ row: { ...row, futureRow: true }, offset: { dx: -1, dy: 2 }, show: 'hover', color: 'red' }),
        zone(),
        note({ id: 'a_2', y: 0.4 }),
        { id: 'a_d', kind: 'drawing', points: [1, 2] },
        'n’importe quoi',
        null,
      ],
    };
    const read = readAnnotations({ annotations: file });
    expect(read.items.map((item) => item.id)).toEqual(['a_1', 'a_z', 'a_2']);
    expect(read.opaque).toHaveLength(3);
    expect(writeAnnotations(read)).toEqual(file);
    expect(readAnnotations({ annotations: writeAnnotations(read) })).toEqual(read);
  });

  it.each([
    note({ id: '' }),
    note({ at: Number.NaN }),
    note({ at: '1000' }),
    note({ text: 12 }),
    note({ row: { categoryId: 'c1' } }),
    note({ row: 'Lieu' }),
    zone({ to: 1000 }),
    zone({ to: undefined }),
  ])('keeps the malformed element %p opaque', (element) => {
    const read = state([element]);
    expect(read.items).toEqual([]);
    expect(read.opaque).toEqual([element]);
  });

  it('gives a second element with the same id a stable new one', () => {
    const items = [note(), note({ text: 'Autre' }), note({ id: 'a_1-2' }), note({ text: 'Troisième' })];
    const read = state(items);
    expect(read.items.map((item) => [item.id, item.text]))
      .toEqual([['a_1', 'Note'], ['a_1-3', 'Autre'], ['a_1-2', 'Note'], ['a_1-4', 'Troisième']]);
    expect(read.opaque).toEqual([]);
    expect(state(items)).toEqual(read);
    expect(readAnnotations({ annotations: writeAnnotations(read) })).toEqual(read);
  });

  const odd = note({
    text: 'x'.repeat(ANNOTATION_TEXT_MAX_LENGTH + 5), show: 'popup', offset: { dx: 1 }, y: 'haut',
  });

  it('keeps optional values it does not understand, and replaces them only for display', () => {
    const read = state([odd, note({ id: 'a_2', text: undefined })]);
    expect(read.items[0]).toEqual(odd);
    expect(read.items[1].text).toBe('');
    expect((writeAnnotations(read).items as unknown[])[0]).toEqual(odd);
    const [resolved] = resolveAnnotationsForGraph(read, []);
    expect(resolved).toMatchObject({ show: 'always', offset: { dx: 0, dy: 0 }, yRatio: 0.5 });
    expect(resolved.text).toHaveLength(ANNOTATION_TEXT_MAX_LENGTH);
    expect(annotationsToTable(read, { formatTime: String })[1][6]).toBe('always');
  });

  it('checks the written values only', () => {
    const moved = unwrap(updateAnnotation(state([odd]), 'a_1', { at: 5 }));
    expect(moved.items[0]).toEqual({ ...odd, at: 5 });
    const { id, ...draft } = odd;
    for (const written of [
      unwrap(updateAnnotation(state([note()]), id, draft as Partial<AnnotationDraft>)),
      unwrap(addAnnotation(state(), odd)),
    ]) {
      expect(written.items[0].text).toHaveLength(ANNOTATION_TEXT_MAX_LENGTH);
      expect(written.items[0].show).toBe('always');
      expect(written.items[0]).not.toHaveProperty('offset');
      expect(written.items[0]).not.toHaveProperty('y');
    }
  });

  it('is read-only for a later version and refuses every change', () => {
    const read = state([note({ row })], { v: 2 });
    expect(read.readOnly).toBe(true);
    expect(read.items).toHaveLength(1);
    expect(writeAnnotations(read).v).toBe(2);
    const refused = { ok: false, error: 'read-only' };
    expect(addAnnotation(read, note({ id: 'a_2' }))).toEqual(refused);
    expect(updateAnnotation(read, 'a_1', { text: 'x' })).toEqual(refused);
    expect(removeAnnotation(read, 'a_1')).toEqual(refused);
    expect(reconcileAnnotationRows(read, protocol('Pièce')).changed).toBe(false);
    expect(followReadingMove(read, { categoryId: 'c1', fromMs: 1000, toMs: 5 }).changed).toBe(false);
    expect(shiftAnnotations(read, 10)).toBe(read);
  });
});

describe('add, update, remove', () => {
  it('generates an identifier that avoids the existing ones', () => {
    const values = [0, 0, 1 / 36 ** 6];
    const random = () => values.shift() ?? 0.5;
    expect(generateAnnotationId(new Set(['a_000000']), random)).toBe('a_000001');
  });

  it('adds without mutating, with a generated identifier', () => {
    const before = state([{ id: 'a_000000', kind: 'drawing' }]);
    const values = [0, 0.5];
    const after = unwrap(
      addAnnotation(before, { kind: 'note', at: 5, text: 'x' }, { random: () => values.shift() ?? 0 }),
    );
    expect(before.items).toEqual([]);
    expect(after.items[0].id).toMatch(/^a_[0-9a-z]{6}$/);
    expect(after.items[0].id).not.toBe('a_000000');
  });

  it('refuses invalid items and taken identifiers', () => {
    const before = state([note()]);
    expect(addAnnotation(before, note())).toEqual({ ok: false, error: 'invalid' });
    expect(addAnnotation(before, { kind: 'zone', at: 5, to: 4, text: '' })).toEqual({ ok: false, error: 'invalid' });
  });

  it('refuses to exceed the maximum number of annotations', () => {
    const full = state(Array.from({ length: ANNOTATIONS_MAX_ITEMS }, (_, i) => note({ id: `a_${i}` })));
    expect(addAnnotation(full, { kind: 'note', at: 1, text: '' })).toEqual({ ok: false, error: 'limit-reached' });
  });

  it('updates, removes a field set to undefined and keeps the identifier', () => {
    const before = state([note({ row, color: 'red' })]);
    const after = unwrap(updateAnnotation(before, 'a_1', { id: 'a_other', text: 'Neuf', row: undefined, y: 0.2 }));
    expect(after.items).toEqual([note({ text: 'Neuf', y: 0.2, color: 'red' })]);
    expect(before.items[0].text).toBe('Note');
    expect(updateAnnotation(before, 'a_1', { at: Infinity })).toEqual({ ok: false, error: 'invalid' });
    expect(updateAnnotation(before, 'a_9', {})).toEqual({ ok: false, error: 'unknown-annotation' });
  });

  it('removes by identifier', () => {
    const before = state([note(), zone()]);
    expect(unwrap(removeAnnotation(before, 'a_1')).items).toEqual([zone()]);
    expect(removeAnnotation(before, 'a_9')).toEqual({ ok: false, error: 'unknown-annotation' });
  });
});

describe('rows', () => {
  const current = state([note({ row })]);

  it('changes nothing when the rows match', () => {
    expect(reconcileAnnotationRows(current, protocol())).toEqual({ state: current, changed: false });
    expect(reconcileAnnotationRows(current, protocol()).state).toBe(current);
  });

  it('follows a rename by identifier', () => {
    const result = reconcileAnnotationRows(current, protocol('Pièce', 'c1', 'Séjour'));
    expect(result.changed).toBe(true);
    expect(result.state.items[0].row).toEqual({ ...row, category: 'Pièce', observable: 'Séjour' });
  });

  it('rewrites the identifiers found by name, also without identifiers', () => {
    for (const source of [current, state([note({ row: { category: 'Lieu', observable: 'Salon' } })])]) {
      const result = reconcileAnnotationRows(source, protocol('Lieu', 'n1', 'Salon', 'n2'));
      expect(result.changed).toBe(true);
      expect(result.state.items[0].row).toEqual({ ...row, categoryId: 'n1', observableId: 'n2' });
    }
  });

  it('prefers the namesake category that holds the observable', () => {
    const items = [...protocol('Lieu', 'x', 'Jardin', 'ox'), ...protocol('Lieu', 'y', 'Salon', 'oy')];
    expect(reconcileAnnotationRows(current, items).state.items[0].row?.categoryId).toBe('y');
  });

  it('keeps an unknown row, which is then not displayed', () => {
    const other = protocol('Posture', 'p', 'Assis', 'pa');
    expect(reconcileAnnotationRows(current, other)).toEqual({ state: current, changed: false });
    expect(resolveAnnotationsForGraph(current, other)).toEqual([]);
  });

  it('keeps the annotation on its category when only the observable is gone', () => {
    const [resolved] = resolveAnnotationsForGraph(current, protocol('Lieu', 'c1', 'Cuisine', 'o9'));
    expect(resolved.categoryId).toBe('c1');
    expect(resolved).not.toHaveProperty('observableName');
  });

  it('resolves rows, heights and defaults', () => {
    const items = [note({ row }), zone(), note({ id: 'a_2', y: 4, show: 'hover', offset: { dx: 3, dy: 4 } })];
    expect(resolveAnnotationsForGraph(state(items), protocol())).toEqual([
      { id: 'a_1', kind: 'note', atMs: 1000, text: 'Note', show: 'always', offset: { dx: 0, dy: 0 }, shape: 'frame', color: 'yellow', categoryId: 'c1', observableName: 'Salon' },
      { id: 'a_z', kind: 'zone', atMs: 1000, toMs: 2000, text: 'Note', show: 'always', offset: { dx: 0, dy: 0 }, shape: 'band', color: 'yellow', yRatio: 0.5 },
      { id: 'a_2', kind: 'note', atMs: 1000, text: 'Note', show: 'hover', offset: { dx: 3, dy: 4 }, shape: 'frame', color: 'yellow', yRatio: 1 },
    ]);
  });
});

describe('follow and shift', () => {
  const move = (source: AnnotationsState, fromMs: number, toMs: number) =>
    followReadingMove(source, { categoryId: 'c1', fromMs, toMs });

  it('moves only the annotations of the category placed exactly on the reading', () => {
    const source = state([
      note({ row }),
      note({ id: 'a_2', at: 1001, row }),
      note({ id: 'a_3', row: { ...row, categoryId: 'c2' } }),
      note({ id: 'a_4' }),
    ]);
    const result = move(source, 1000, 1500);
    expect(result.changed).toBe(true);
    expect(result.state.items.map((item) => item.at)).toEqual([1500, 1001, 1000, 1000]);
    expect(move(source, 7, 8)).toEqual({ state: source, changed: false });
  });

  it('moves a zone end, and leaves the zone when it would be empty or reversed', () => {
    const source = state([zone({ row })]);
    expect(move(source, 2000, 2500).state.items[0]).toMatchObject({ at: 1000, to: 2500 });
    expect(move(source, 1000, 500).state.items[0]).toMatchObject({ at: 500, to: 2000 });
    expect(move(source, 1000, 2000).changed).toBe(false);
    expect(move(source, 2000, 900).changed).toBe(false);
  });

  it('changes the observable within [start, end)', () => {
    const source = state([
      note({ row }),
      note({ id: 'a_2', at: 2000, row }),
      note({ id: 'a_3', at: 999, row }),
      note({ id: 'a_4', row: { ...row, observable: 'Cuisine' } }),
    ]);
    const change = { categoryId: 'c1', from: 'Salon', to: 'Jardin', startMs: 1000, endMs: 2000 };
    const result = followObservableChange(source, change);
    expect(result.state.items.map((item) => item.row?.observable)).toEqual(['Jardin', 'Salon', 'Salon', 'Cuisine']);
    expect(result.state.items[0].row).not.toHaveProperty('observableId');
    const open = followObservableChange(source, { ...change, endMs: null });
    expect(open.state.items[1].row?.observable).toBe('Jardin');
  });

  it('shifts every instant', () => {
    const shifted = shiftAnnotations(state([note(), zone()]), -100);
    expect(shifted.items.map((item) => [item.at, item.to])).toEqual([[900, undefined], [900, 1900]]);
  });
});

describe('mergeAnnotations', () => {
  it('concatenates, renames duplicates and drops row identifiers', () => {
    const left = state([note({ row })], { visible: false, a: 1 });
    const right = state([zone({ id: 'a_1' }), { kind: 'drawing' }], { visible: false, a: 2, b: 3 });
    const merged = mergeAnnotations([{ state: left }, { state: right }]);
    expect(merged.items[0]).toEqual(note({ row: { category: 'Lieu', observable: 'Salon' } }));
    expect(merged.items[1]).toMatchObject({ at: 1000, to: 2000 });
    expect(merged.items[1].id).not.toBe('a_1');
    expect(merged.opaque).toEqual([{ kind: 'drawing' }]);
    expect(merged.extra).toEqual({ a: 1, b: 3 });
    expect(merged.visible).toBe(false);
    expect(left.items[0].row).toEqual(row);
  });

  it('is visible when one annotated source is, ignoring sources without annotations', () => {
    const hidden = state([note()], { visible: false });
    expect(mergeAnnotations([{ state: hidden }, { state: state([zone()]) }]).visible).toBe(true);
    expect(mergeAnnotations([{ state: hidden }, { state: readAnnotations(null) }]).visible).toBe(false);
  });

  it('keeps every annotation, even above the maximum', () => {
    const many = (prefix: string) =>
      state(Array.from({ length: ANNOTATIONS_MAX_ITEMS }, (_, i) => note({ id: `${prefix}${i}` })));
    const merged = mergeAnnotations([{ state: many('l') }, { state: many('r') }]);
    expect(merged.items).toHaveLength(2 * ANNOTATIONS_MAX_ITEMS);
    expect(addAnnotation(merged, { kind: 'note', at: 1, text: '' })).toEqual({ ok: false, error: 'limit-reached' });
  });

  it('gives the rows the identifiers of the merged protocol', () => {
    const source = state([note({ row })]);
    const merged = mergeAnnotations([
      { state: source, itemIds: new Map([['c1', 'n1'], ['o1', 'n2']]) },
      { state: source, itemIds: new Map([['c1', 'm1']]) },
    ]);
    expect(merged.items.map((item) => item.row)).toEqual([
      { ...row, categoryId: 'n1', observableId: 'n2' },
      { category: 'Lieu', observable: 'Salon', categoryId: 'm1' },
    ]);
  });

  it('stays read-only when a source comes from a later version', () => {
    const merged = mergeAnnotations([{ state: state([note()], { v: 2 }) }, { state: state() }]);
    expect(merged).toMatchObject({ v: 2, readOnly: true });
  });
});

describe('annotationsToTable', () => {
  it('lists column codes then the annotations in time order', () => {
    const source = state([zone({ row: { category: 'Lieu' } }), note({ at: 10, row })]);
    expect(annotationsToTable(source, { formatTime: (ms) => `t${ms}` })).toEqual([
      ['at', 'to', 'kind', 'category', 'observable', 'text', 'show', 'shape', 'color', 'visible'],
      ['t10', '', 'note', 'Lieu', 'Salon', 'Note', 'always', 'frame', 'yellow', 'yes'],
      ['t1000', 't2000', 'zone', 'Lieu', '', 'Note', '', 'band', 'yellow', 'yes'],
    ]);
  });
});
