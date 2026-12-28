import {
  addAnnotation,
  ANNOTATION_LEGEND_NAME_MAX_LENGTH,
  ANNOTATIONS_SUMMARY_MAX_LENGTH,
  annotationsToTable,
  groupAnnotations,
  mergeAnnotations,
  readAnnotations,
  resolveAnnotationsForGraph,
  setAnnotationLegendName,
  setAnnotationsHidden,
  setAnnotationsSummary,
  updateAnnotation,
  writeAnnotations,
  type AnnotationDraft,
  type AnnotationItem,
  type AnnotationsResult,
  type AnnotationsState,
} from '../../annotations';

const note = (patch: Record<string, unknown> = {}): AnnotationItem =>
  ({ id: 'a_1', kind: 'note', at: 1000, text: 'Note', ...patch });
const zone = (patch: Record<string, unknown> = {}): AnnotationItem =>
  note({ id: 'a_z', kind: 'zone', to: 2000, ...patch });
const state = (items: unknown[] = [], container: Record<string, unknown> = {}): AnnotationsState =>
  readAnnotations({ annotations: { v: 1, visible: true, items, ...container } });
const unwrap = (result: AnnotationsResult): AnnotationsState => {
  if (!result.ok) throw new Error(result.error);
  return result.state;
};

describe('lecture tolérante des formes, couleurs et masquage', () => {
  it('réécrit les valeurs inconnues telles quelles et montre celles par défaut', () => {
    const items = [
      note({ shape: 'hexagone', color: 'fuchsia', hidden: 'oui' }),
      note({ id: 'a_2', shape: 'band', color: 3 }),
      zone({ shape: 'cloud' }),
    ];
    const read = state(items);
    expect(writeAnnotations(read).items).toEqual(items);
    expect(resolveAnnotationsForGraph(read, []).map((a) => [a.shape, a.color]))
      .toEqual([['frame', 'yellow'], ['frame', 'yellow'], ['band', 'yellow']]);
  });

  it('ignore une synthèse ou une légende mal typée', () => {
    for (const container of [
      { summary: 12, legend: 'x' },
      { summary: ['a'], legend: { shapes: ['x'], colors: { red: 4, blue: '' } } },
    ]) {
      const read = state([], container);
      expect([read.summary, read.legend]).toEqual(['', { shapes: {}, colors: {} }]);
      expect(writeAnnotations(read)).toEqual({ v: 1, visible: true, items: [] });
    }
  });

  it('garde les clés inconnues d’une légende qui porte des noms', () => {
    const container = { summary: 'Bilan', legend: { shapes: { cloud: 'Idée' }, colors: {}, icons: { a: 'b' } } };
    expect(writeAnnotations(state([], container))).toEqual({ v: 1, visible: true, items: [], ...container });
  });

  it('relit et réécrit à l’identique un fichier de la version précédente', () => {
    const file = {
      v: 1,
      visible: true,
      items: [note({ show: 'hover', offset: { dx: 1, dy: 2 }, y: 0.3 }), zone({ row: { category: 'Lieu' } })],
    };
    expect(writeAnnotations(readAnnotations({ annotations: file }))).toStrictEqual(file);
  });
});

describe('saisie de la forme et de la couleur', () => {
  it('écrit les valeurs connues et ignore les autres à l’ajout et à la modification', () => {
    const added = unwrap(addAnnotation(state(), note({ shape: 'burst', color: 'teal' })));
    expect(added.items[0]).toMatchObject({ shape: 'burst', color: 'teal' });
    const bad = { shape: 'hexagone', color: 'fuchsia' } as unknown as Partial<AnnotationDraft>;
    expect(unwrap(addAnnotation(state(), { ...note(), ...bad } as AnnotationDraft)).items[0]).toEqual(note());
    expect(unwrap(updateAnnotation(added, 'a_1', bad)).items[0]).toEqual(added.items[0]);
    expect(unwrap(updateAnnotation(added, 'a_1', { shape: undefined })).items[0]).not.toHaveProperty('shape');
  });
});

describe('synthèse, légende et masquage', () => {
  it('coupe la synthèse et ne l’écrit pas vide', () => {
    const written = unwrap(setAnnotationsSummary(state(), `  ${'x'.repeat(ANNOTATIONS_SUMMARY_MAX_LENGTH + 5)}  `));
    expect(written.summary).toBe('x'.repeat(ANNOTATIONS_SUMMARY_MAX_LENGTH));
    expect(writeAnnotations(unwrap(setAnnotationsSummary(written, '  ')))).not.toHaveProperty('summary');
  });

  it('corrige une synthèse déjà trop longue sans en perdre la fin', () => {
    const long = `${'x'.repeat(ANNOTATIONS_SUMMARY_MAX_LENGTH)} fin`;
    const merged = state([], { summary: long });
    expect(unwrap(setAnnotationsSummary(merged, long.slice(1))).summary).toBe(long.slice(1));
  });

  it('nomme, coupe et retire un nom ; une légende vidée n’est plus écrite', () => {
    const named = unwrap(setAnnotationLegendName(state(), 'colors', 'red', ` ${'n'.repeat(60)} `));
    expect(named.legend).toEqual({ shapes: {}, colors: { red: 'n'.repeat(ANNOTATION_LEGEND_NAME_MAX_LENGTH) } });
    expect(writeAnnotations(named).legend).toEqual(named.legend);
    expect(writeAnnotations(unwrap(setAnnotationLegendName(named, 'colors', 'red', ' '))))
      .not.toHaveProperty('legend');
  });

  it('masque du graphe mais pas du tableau, puis remontre sans laisser de champ', () => {
    const before = state([note(), zone()]);
    const masked = unwrap(setAnnotationsHidden(before, ['a_1'], true));
    expect(resolveAnnotationsForGraph(masked, []).map((a) => a.id)).toEqual(['a_z']);
    expect(annotationsToTable(masked, { formatTime: String }).slice(1).map((row) => row[9])).toEqual(['no', 'yes']);
    expect(before.items[0]).toEqual(note());
    expect(unwrap(setAnnotationsHidden(masked, ['a_1'], false)).items).toStrictEqual(before.items);
  });

  it('refuse tout en lecture seule', () => {
    const read = state([note()], { v: 2 });
    const refused = { ok: false, error: 'read-only' };
    expect(setAnnotationsSummary(read, 'x')).toEqual(refused);
    expect(setAnnotationLegendName(read, 'shapes', 'cloud', 'x')).toEqual(refused);
    expect(setAnnotationsHidden(read, ['a_1'], true)).toEqual(refused);
  });
});

describe('groupAnnotations', () => {
  const items = [
    note({ id: 'c', at: 30, color: 'red' }),
    note({ id: 'a', at: 10, color: 'blue', shape: 'cloud' }),
    note({ id: 'b', at: 20, color: 'red', shape: 'inconnue' }),
  ];
  const ids = (by: 'time' | 'shape' | 'color') =>
    groupAnnotations(items, by).map((group) => [group.key, group.items.map((item) => item.id)]);

  it('range dans le temps, les groupes suivant leur première annotation', () => {
    expect(ids('time')).toEqual([[null, ['a', 'b', 'c']]]);
    expect(ids('color')).toEqual([['blue', ['a']], ['red', ['b', 'c']]]);
    expect(ids('shape')).toEqual([['cloud', ['a']], ['frame', ['b', 'c']]]);
    expect(items[0]!.id).toBe('c');
  });
});

describe('mergeAnnotations : synthèses et légendes', () => {
  it('joint les synthèses sans répétition et garde le premier nom donné', () => {
    const left = state([], { summary: 'A', legend: { colors: { red: 'Stress' } } });
    const right = state([], { summary: 'B', legend: { colors: { red: 'Joie', blue: 'Calme' }, shapes: { cloud: 'Idée' } } });
    const merged = mergeAnnotations([{ state: left }, { state: right }, { state: left }, { state: state() }]);
    expect(merged.summary).toBe('A\n\nB');
    expect(merged.legend).toEqual({ shapes: { cloud: 'Idée' }, colors: { red: 'Stress', blue: 'Calme' } });
  });

  it('garde à la fusion les clés inconnues des légendes, la première source l’emportant', () => {
    const left = state([], { legend: { icons: { a: 'gauche' } } });
    const right = state([], { legend: { icons: { a: 'droite' }, order: ['red'], colors: { red: 'Joie' } } });
    const merged = mergeAnnotations([{ state: left }, { state: right }]);
    expect(writeAnnotations(merged).legend)
      .toEqual({ shapes: {}, colors: { red: 'Joie' }, icons: { a: 'gauche' }, order: ['red'] });
  });
});
