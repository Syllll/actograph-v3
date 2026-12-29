/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { EventEmitter } from 'events';
import { nextTick, reactive, ref } from 'vue';
import { isEditorOpen } from 'src/utils/open-editors';
import { useGraphAnnotations } from './use-graph-annotations';

const mockState = reactive({
  sharedState: { currentObservation: null as Record<string, any> | null, loading: false },
  protocol: { sharedState: { currentProtocol: null as Record<string, any> | null } },
});
const mockEditable = ref(true);
const mockTool = ref<'view' | 'adjust' | 'annotate'>('annotate');
const mockRecord = jest.fn();
const mockPatch = jest.fn(async (patch: Record<string, unknown>) => {
  const current = mockState.sharedState.currentObservation as Record<string, any>;
  mockState.sharedState.currentObservation = { ...current, meta: { ...current.meta, ...patch } };
});
const mockSettle = jest.fn(async () => true);
const mockNotify = jest.fn();
const mockStyle = ref({ shape: 'frame', color: 'yellow' });
const mockSetStyle = jest.fn();
const mockOpenPanel = jest.fn();
/** Éditeur ouvert : `close` rejoue sa fermeture. */
let mockEditor: { props: Record<string, any>; close: (result: Record<string, unknown>) => void } | null = null;

jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockState }));
jest.mock('src/composables/use-observation-editable', () => ({ useObservationEditable: () => mockEditable }));
jest.mock('src/composables/graph-tools/meta-patch', () => ({
  applyObservationMetaPatch: (patch: Record<string, unknown>) => mockPatch(patch),
  bindObservationMeta: () => undefined,
}));
jest.mock('src/composables/graph-tools/use-graph-tools', () => ({
  useGraphTools: () => ({ tool: mockTool, annotationStyle: mockStyle, setAnnotationStyle: mockSetStyle }),
}));
jest.mock('src/composables/graph-tools/use-annotations-panel', () => ({ openAnnotationsPanel: () => mockOpenPanel() }));
jest.mock('src/composables/graph-tools/use-graph-history', () => ({
  runGraphWrite: (task: () => Promise<void>) => Promise.resolve().then(task),
  settlePendingMeta: () => mockSettle(),
  pushHistoryEntry: (entry: unknown) => mockRecord(entry),
}));
jest.mock('@components/graph-tools/AnnotationEditor.vue', () => ({ name: 'AnnotationEditor' }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('quasar', () => ({
  Notify: { create: (options: unknown) => mockNotify(options) },
  Dialog: {
    create: (options: { componentProps: Record<string, any> }) => {
      let ok: (result: unknown) => void = () => undefined;
      let dismiss: () => void = () => undefined;
      const chain = {
        onOk: (callback: typeof ok) => { ok = callback; return chain; },
        onDismiss: (callback: typeof dismiss) => { dismiss = callback; return chain; },
        hide: () => chain,
      };
      mockEditor = {
        props: options.componentProps,
        close: (result) => {
          const { shape, color } = options.componentProps;
          ok({ text: '', show: 'always', shape, color, deleted: false, hidden: false, ...result });
          dismiss();
        },
      };
      return chain;
    },
  },
}));

const protocol = {
  _items: [{ id: 'c1', type: 'category', name: 'Lieu', children: [{ id: 'o1', type: 'observable', name: 'Salon' }] }],
};
const client = { x: 10, y: 20 };
const items = () => mockState.sharedState.currentObservation?.meta.annotations?.items ?? [];

let detach: () => void = () => undefined;
const attach = () => {
  const events = new EventEmitter();
  const setAnnotations = jest.fn();
  const annotations = useGraphAnnotations();
  detach = annotations.attach({ events, setAnnotations } as any);
  const shown = () => setAnnotations.mock.calls[setAnnotations.mock.calls.length - 1];
  return { events, setAnnotations, annotations, shown };
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  jest.clearAllMocks();
  mockEditor = null;
  mockEditable.value = true;
  mockTool.value = 'annotate';
  mockState.sharedState.currentObservation = { id: 7, meta: {} };
  mockState.protocol.sharedState.currentProtocol = protocol;
});
afterEach(() => { mockEditor?.close({ deleted: true }); detach(); jest.restoreAllMocks(); });

const stored = (patch: Record<string, unknown> = {}) => ({
  annotations: {
    v: 1, visible: true,
    items: [{ id: 'a_1', kind: 'note', at: 100, text: 'Avant', row: { categoryId: 'c1', category: 'Lieu' }, ...patch }],
  },
});

describe('annotations du graphe', () => {
  it('une création n’est écrite et inscrite qu’avec un texte', async () => {
    const { events, shown } = attach();
    events.emit('annotationCreate', { kind: 'note', atMs: 500, categoryId: 'c1', observableName: 'Salon', client });
    await flush();
    // Affichée dès l'ouverture de l'éditeur, pas encore écrite.
    expect(shown()[0]).toHaveLength(1);
    expect(mockPatch).not.toHaveBeenCalled();
    mockEditor?.close({ text: '  Pause  ', show: 'hover' });
    await flush();
    expect(items()).toEqual([expect.objectContaining({
      kind: 'note', at: 500, text: 'Pause', show: 'hover', offset: { dx: 0, dy: -56 },
      row: { categoryId: 'c1', category: 'Lieu', observable: 'Salon', observableId: 'o1' },
    })]);
    expect(mockRecord).toHaveBeenCalledWith({
      label: { code: 'annotation-add', counts: { created: 0, updated: 0, deleted: 0 }, params: { text: 'Pause' } },
      meta: { before: { annotations: undefined }, after: { annotations: mockState.sharedState.currentObservation?.meta.annotations } },
    });
  });

  it('enregistrement échoué : l’éditeur se rouvre avec le texte, le second essai l’écrit', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { events, shown } = attach();
    events.emit('annotationCreate', { kind: 'note', atMs: 500, client });
    mockPatch.mockRejectedValueOnce(new Error('hors ligne'));
    mockEditor?.close({ text: 'Long texte', show: 'hover' });
    mockEditor = null;
    await flush();
    expect(mockEditor).toMatchObject({ props: { text: 'Long texte', display: 'hover', client } });
    expect(shown()[0]).toHaveLength(1);
    expect(isEditorOpen()).toBe(true);
    (mockEditor as any).close({ text: 'Long texte', show: 'hover' });
    await flush();
    expect(items()).toEqual([expect.objectContaining({ text: 'Long texte', show: 'hover', at: 500 })]);
    expect(isEditorOpen()).toBe(false);
  });

  it('correction refusée (autre écriture en attente) : même chose', async () => {
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    const { events } = attach();
    await flush();
    events.emit('annotationTap', { id: 'a_1', client });
    mockSettle.mockResolvedValueOnce(false);
    mockEditor?.close({ text: 'Après' });
    mockEditor = null;
    await flush();
    expect(mockEditor).toMatchObject({ props: { text: 'Après' } });
    expect(items()[0].text).toBe('Avant');
    expect(mockNotify).toHaveBeenCalledWith({ type: 'warning', message: 'graphTools.history.annotationsPending' });
  });

  it('échec pendant qu’un autre éditeur est ouvert : rouvert à sa fermeture', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    const { events } = attach();
    await flush();
    events.emit('annotationTap', { id: 'a_1', client });
    mockPatch.mockRejectedValueOnce(new Error('hors ligne'));
    mockEditor?.close({ text: 'Après' });
    events.emit('annotationTap', { id: 'a_1', client });
    await flush();
    expect(mockEditor?.props.text).toBe('Avant');
    mockEditor?.close({ text: 'Avant' });
    expect(mockEditor?.props.text).toBe('Après');
  });

  it('chronique changée pendant l’enregistrement : l’éditeur ne se rouvre pas', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { events } = attach();
    events.emit('annotationCreate', { kind: 'note', atMs: 500, client });
    mockPatch.mockImplementationOnce(async () => {
      mockState.sharedState.currentObservation = { id: 9, meta: {} };
      throw new Error('hors ligne');
    });
    mockEditor?.close({ text: 'Texte' });
    mockEditor = null;
    await flush();
    expect(mockEditor).toBeNull();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('fermée sans texte, la création est retirée sans rien écrire', async () => {
    const { events, shown } = attach();
    events.emit('annotationCreate', { kind: 'zone', atMs: 500, toMs: 900, client });
    mockEditor?.close({ text: '   ' });
    await flush();
    expect(shown()[0]).toEqual([]);
    expect(mockPatch).not.toHaveBeenCalled();
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it('toucher ouvre l’éditeur ; vider le texte supprime l’annotation', async () => {
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    const { events } = attach();
    events.emit('annotationTap', { id: 'a_1', client });
    expect(mockEditor?.props).toMatchObject({ text: 'Avant', kind: 'note', client });
    mockEditor?.close({ text: 'Après' });
    await flush();
    expect(items()[0].text).toBe('Après');
    events.emit('annotationTap', { id: 'a_1', client });
    mockEditor?.close({ text: '' });
    await flush();
    expect(items()).toEqual([]);
    expect(mockRecord.mock.calls.map(([entry]) => entry.label.code))
      .toEqual(['annotation-edit', 'annotation-delete']);
  });

  it('un déplacement applique ancrage, ligne ou hauteur, et décalage', async () => {
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    const { events } = attach();
    events.emit('annotationChange', { id: 'a_1', patch: { atMs: 300, categoryId: null, observableName: null, yRatio: 0.3 } });
    await flush();
    expect(items()[0]).toEqual({ id: 'a_1', kind: 'note', at: 300, y: 0.3, text: 'Avant' });
    events.emit('annotationChange', { id: 'a_1', patch: { categoryId: 'c1', observableName: 'Salon', offset: { dx: 4, dy: 5 } } });
    await flush();
    expect(items()[0]).toMatchObject({ row: { categoryId: 'c1', observableId: 'o1' }, offset: { dx: 4, dy: 5 } });
    expect(items()[0]).not.toHaveProperty('y');
  });

  it('une zone garde les lignes couvertes, en change, puis quitte le tracé', async () => {
    const lieu = { categoryId: 'c1', category: 'Lieu' };
    const salon = { ...lieu, observableId: 'o1', observable: 'Salon' };
    const { events, shown } = attach();
    mockStyle.value = { shape: 'arrow', color: 'blue' };
    events.emit('annotationCreate', {
      kind: 'zone', atMs: 500, toMs: 900, rows: [{ categoryId: 'c1', observableName: 'Salon' }, { categoryId: 'c1' }], client,
    });
    await flush();
    expect(shown()[0]).toHaveLength(1);
    mockEditor?.close({ text: 'Service' });
    await flush();
    expect(items()[0]).toMatchObject({ kind: 'zone', shape: 'arrow', row: salon, rows: [salon, lieu] });
    const { id } = items()[0];
    events.emit('annotationChange', { id, patch: { rows: [{ categoryId: 'c1' }] } });
    await flush();
    expect(items()[0]).toMatchObject({ row: lieu });
    expect(items()[0].row).not.toHaveProperty('observable');
    events.emit('annotationChange', {
      id, patch: { rows: null, categoryId: null, observableName: null, yRatio: 1, offset: { dx: 0, dy: 30 } },
    });
    await flush();
    expect(items()[0]).toMatchObject({ y: 1, offset: { dx: 0, dy: 30 } });
    expect(items()[0]).not.toHaveProperty('row');
    expect(items()[0]).not.toHaveProperty('rows');
  });

  it('hors de l’outil Annoter ou en lecture seule, rien n’est écrit et le graphe est resynchronisé', async () => {
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    mockTool.value = 'view';
    const { events, setAnnotations } = attach();
    await flush();
    setAnnotations.mockClear();
    events.emit('annotationChange', { id: 'a_1', patch: { atMs: 900 } });
    expect(setAnnotations).toHaveBeenCalledTimes(1);
    mockTool.value = 'annotate';
    mockEditable.value = false;
    events.emit('annotationCreate', { kind: 'note', atMs: 1, client });
    expect(mockEditor).toBeNull();
    expect(mockNotify).toHaveBeenCalled();
    expect(mockPatch).not.toHaveBeenCalled();
  });

  it('refuse au plafond', () => {
    const many = Array.from({ length: 500 }, (_, index) => ({ id: `a_${index}`, kind: 'note', at: index, text: 'x' }));
    mockState.sharedState.currentObservation = { id: 7, meta: { annotations: { items: many } } };
    const { events } = attach();
    events.emit('annotationCreate', { kind: 'note', atMs: 1, client });
    expect(mockEditor).toBeNull();
    expect(mockNotify).toHaveBeenCalledWith({ type: 'warning', message: 'graphAnnotations.limitReached' });
  });

  it('réconcilie les lignes au changement de protocole, sans historique', async () => {
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    attach();
    await flush();
    expect(mockPatch).not.toHaveBeenCalled();
    mockState.protocol.sharedState.currentProtocol = { _items: [{ ...protocol._items[0], name: 'Pièce' }] };
    await flush();
    expect(items()[0].row).toMatchObject({ categoryId: 'c1', category: 'Pièce' });
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it('affiche et masque sans historique ; choisir Annoter affiche', async () => {
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    mockTool.value = 'view';
    const { annotations, shown } = attach();
    await annotations.setVisible(false);
    await flush();
    expect(annotations.visible.value).toBe(false);
    expect(shown()[1]).toEqual({ visible: false });
    mockTool.value = 'annotate';
    await flush();
    expect(annotations.visible.value).toBe(true);
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it('en lecture seule, masquer reste un réglage local', async () => {
    mockState.sharedState.currentObservation = { id: 8, meta: stored() };
    mockEditable.value = false;
    const { annotations } = attach();
    await annotations.setVisible(false);
    expect(annotations.visible.value).toBe(false);
    expect(mockPatch).not.toHaveBeenCalled();
    mockEditable.value = true;
    await annotations.setVisible(true);
  });

  it('une création prend l’aspect choisi ; celui de l’éditeur sert aux suivantes', async () => {
    mockStyle.value = { shape: 'cloud', color: 'blue' };
    const { events } = attach();
    events.emit('annotationCreate', { kind: 'note', atMs: 500, client });
    mockStyle.value = { shape: 'frame', color: 'yellow' };
    expect(mockEditor?.props).toMatchObject({ shape: 'cloud', color: 'blue', posed: false });
    mockEditor?.close({ text: 'Idée', color: 'red' });
    await flush();
    expect(items()[0]).toMatchObject({ shape: 'cloud', color: 'red' });
    expect(mockSetStyle).toHaveBeenCalledWith('note', { shape: 'cloud', color: 'red' });
  });

  it('« Masquer » dans l’éditeur masque et dit où retrouver l’annotation', async () => {
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    const { events, shown } = attach();
    await flush();
    events.emit('annotationTap', { id: 'a_1', client });
    expect(mockEditor?.props.posed).toBe(true);
    mockEditor?.close({ text: 'Avant', hidden: true });
    await flush();
    expect(items()[0]).toMatchObject({ text: 'Avant', hidden: true });
    expect(shown()[0]).toEqual([]);
    expect(mockRecord.mock.calls[0][0].label.code).toBe('annotation-hide');
    expect(mockNotify).toHaveBeenCalledWith({
      message: 'graphAnnotations.hiddenNotice',
      actions: [expect.objectContaining({ label: 'graphAnnotations.openList' })],
    });
    mockNotify.mock.calls[0][0].actions[0].handler();
    expect(mockOpenPanel).toHaveBeenCalledTimes(1);
  });

  it('« Masquer » après avoir effacé le texte : masquée, pas supprimée, avec son texte', async () => {
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    const { events } = attach();
    await flush();
    events.emit('annotationTap', { id: 'a_1', client });
    mockEditor?.close({ text: ' ', hidden: true });
    await flush();
    expect(items()[0]).toMatchObject({ text: 'Avant', hidden: true });
  });

  it('depuis la liste : aspect, masquage et suppression, chacun dans l’historique', async () => {
    mockState.sharedState.currentObservation = { id: 7, meta: stored() };
    const { annotations } = attach();
    await flush();
    await annotations.restyle('a_1', { shape: 'burst', color: 'teal' });
    // Déjà cette couleur : rien à annuler de plus.
    await annotations.restyle('a_1', { color: 'teal' });
    expect(items()[0]).toMatchObject({ shape: 'burst', color: 'teal' });
    await annotations.setHidden(['a_1'], true);
    expect(items()[0].hidden).toBe(true);
    await annotations.setHidden(['a_1'], false);
    expect(items()[0]).not.toHaveProperty('hidden');
    annotations.remove('a_1');
    await flush();
    expect(items()).toEqual([]);
    expect(mockRecord.mock.calls.map(([entry]) => entry.label.code))
      .toEqual(['annotation-style', 'annotation-hide', 'annotation-show', 'annotation-delete']);
  });

  it('synthèse et noms de la légende : écrits dans la chronique, sans écriture inutile', async () => {
    const written = () => mockState.sharedState.currentObservation?.meta.annotations;
    const { annotations } = attach();
    await annotations.setSummary('  Bilan  ');
    await annotations.setLegendName('colors', 'red', ' Stress ');
    await annotations.setLegendName('shapes', 'cloud', 'Idée');
    expect(written()).toMatchObject({ summary: 'Bilan', legend: { colors: { red: 'Stress' }, shapes: { cloud: 'Idée' } } });
    await annotations.setSummary('Bilan');
    await annotations.setLegendName('colors', 'red', 'Stress');
    expect(mockPatch).toHaveBeenCalledTimes(3);
    expect(mockRecord.mock.calls.map(([entry]) => entry.label.code))
      .toEqual(['annotation-summary', 'annotation-legend', 'annotation-legend']);
  });
});
