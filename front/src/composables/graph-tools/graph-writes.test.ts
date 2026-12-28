/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 *
 * Écritures des outils du graphe, avec les vrais composables : lot de relevés
 * (`commit`), copie d'origine, suivi des annotations, historique,
 * rétablissement, disponibilité et outil par défaut. L'API est simulée.
 */
import { nextTick, reactive, ref } from 'vue';
import { compareReadingsByTime, summarizeBatch, type ReadingBatchOperation } from '@actograph/core';
import { usePlotEditingAvailability } from 'src/composables/use-plot-editing-availability';
import { runGraphWrite, useGraphHistory } from './use-graph-history';
import { useGraphTools } from './use-graph-tools';
import { useOriginalReadings } from './use-original-readings';
import { useReadingsBatch, type ReadingsBatchPlanner } from './use-readings-batch';

type Item = Record<string, any>;
const calls: string[] = [];
let nextId = 100;

const mockState = reactive({
  sharedState: {
    currentObservation: null as Item | null, readOnlyObservation: null as Item | null, isPlaying: false, startTime: null as Date | null,
  },
  isChronometerMode: ref(false),
  protocol: { sharedState: { currentProtocol: { _items: [] as Item[] } } },
  readings: { sharedState: { currentReadings: [] as Item[] }, methods: { applyReadingsBatch: jest.fn(), settleReadings: jest.fn() } },
});
const mockUpdate = jest.fn();
const mockFindOne = jest.fn();
const mockNotify = jest.fn();
const mockRequest = jest.fn<Promise<number | null>, []>();
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockState }));
jest.mock('@services/observations/index.service', () => ({
  observationService: {
    update: (...args: unknown[]) => mockUpdate(...args),
    findOne: (...args: unknown[]) => mockFindOne(...args),
  },
}));
jest.mock('src/composables/use-window-sync', () => ({ useWindowSync: () => ({ canEdit: () => true }) }));
jest.mock('src/platform/runtime', () => ({ isWeb: false }));
jest.mock('src/utils/observation-mutation-guard', () => ({ isObservationMutationBlocked: () => false }));
jest.mock('./use-adjust-consent', () => ({
  useAdjustConsent: () => ({ request: () => mockRequest(), asking: { value: false } }),
}));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, te: () => true }) }));
jest.mock('quasar', () => ({ Notify: { create: (options: unknown) => { mockNotify(options); return () => undefined; } } }));

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 24, 10, 0, seconds));
const rows = () => mockState.readings.sharedState.currentReadings
  .map(({ type, name, dateTime }) => `${type}:${name}@${new Date(dateTime).getUTCSeconds()}`);
const meta = () => mockState.sharedState.currentObservation?.meta as Item;

/** Le lot tel que l'API l'applique : identifiants neufs pour les créations. */
async function applyBatch(operations: readonly ReadingBatchOperation[]) {
  calls.push('lot');
  const createdRefs: Record<string, string> = {};
  let next = [...mockState.readings.sharedState.currentReadings];
  for (const operation of operations) {
    if (operation.type === 'create') {
      nextId += 1;
      createdRefs[operation.key] = `id:${nextId}`;
      next.push({ ...operation.reading, id: nextId });
    } else {
      const matches = (reading: Item) => `id:${reading.id}` === operation.readingId;
      if (!next.some(matches)) throw new RangeError('relevé inconnu');
      next = operation.type === 'delete'
        ? next.filter((reading) => !matches(reading))
        : next.map((reading) => (matches(reading) ? { ...reading, ...operation.patch } : reading));
    }
  }
  mockState.readings.sharedState.currentReadings = next
    .sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime());
  return { createdRefs };
}

const CONSENT = { readingsAdjustment: { v: 1, acceptedAt: '2026-12-24T09:00:00.000Z' } };
let observationId = 0;
/** Ouvre une chronique neuve : l'historique et l'outil repartent de zéro. */
function open(chronicleMeta: Item = { chronicleType: 'direct', ...CONSENT }) {
  observationId += 1;
  mockState.readings.sharedState.currentReadings = [
    { id: 1, type: 'start', name: 'Début', dateTime: at(0) },
    { id: 2, type: 'data', name: 'Salon', dateTime: at(10) },
    { id: 3, type: 'data', name: 'Terrasse', dateTime: at(20) },
    { id: 4, type: 'stop', name: 'Fin', dateTime: at(30) },
  ];
  mockState.sharedState.currentObservation = { id: observationId, name: 'C', mode: 'calendar', meta: chronicleMeta };
}
const move = (id: number, seconds: number): ReadingBatchOperation[] =>
  [{ type: 'update', readingId: `id:${id}`, patch: { dateTime: at(seconds) } }];
const remove = (id: number): ReadingBatchOperation[] => [{ type: 'delete', readingId: `id:${id}` }];
const write = (plan: ReadingsBatchPlanner) => useReadingsBatch().commit(plan);
const commit = async (operations: ReadingBatchOperation[], extra: Item = {}) =>
  (await write(() => ({ operations, summary: summarizeBatch('move-mark', operations), ...extra }))).ok;
/** Attend la fin des écritures demandées. */
const idle = () => runGraphWrite(async () => undefined);
const messages = () => mockNotify.mock.calls.map(([options]) => options.message);

beforeEach(() => {
  jest.clearAllMocks();
  calls.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockUpdate.mockImplementation(async (_id: number, patch: Item) => { calls.push(`meta:${Object.keys(patch.meta).join()}`); });
  mockState.readings.methods.applyReadingsBatch.mockImplementation(applyBatch);
  mockState.readings.methods.settleReadings.mockResolvedValue(undefined);
  mockFindOne.mockResolvedValue({ meta: {} });
  mockRequest.mockResolvedValue(null);
  Object.assign(mockState.sharedState, { readOnlyObservation: null, isPlaying: false, startTime: null });
  // Enregistre les observateurs de changement de chronique avant d'en ouvrir une.
  useGraphHistory();
  useGraphTools();
  useOriginalReadings();
  open();
});
afterEach(() => jest.restoreAllMocks());

describe('commit', () => {
  it('garde les relevés d’origine avant le premier lot, puis plus jamais', async () => {
    expect(await commit(move(2, 12))).toBe(true);
    expect(calls).toEqual(['meta:originalReadings', 'lot']);
    const { snapshot } = useOriginalReadings();
    expect(snapshot.value?.readings.map(({ ms }) => new Date(ms).getUTCSeconds())).toEqual([0, 10, 20, 30]);
    const copy = meta().originalReadings;
    expect(await commit(move(2, 14))).toBe(true);
    expect(calls).toEqual(['meta:originalReadings', 'lot', 'lot']);
    expect(meta().originalReadings).toBe(copy);
  });

  it('copie impossible : aucun relevé écrit, état local rétabli', async () => {
    mockUpdate.mockRejectedValueOnce(new Error('hors ligne'));
    expect(await commit(move(2, 12))).toBe(false);
    expect(calls).toEqual([]);
    expect(meta()).not.toHaveProperty('originalReadings');
    expect(useGraphHistory().entries.value).toHaveLength(0);
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'graphTools.original.keepFailed' }));
  });

  it('type libre : pas de copie', async () => {
    open({ chronicleType: 'manual', entryMode: 'manual' });
    expect(await commit(move(2, 12))).toBe(true);
    expect(calls).toEqual(['lot']);
  });

  it('lot refusé : faux, message, pas d’action', async () => {
    mockState.readings.methods.applyReadingsBatch.mockRejectedValueOnce(new Error('refusé'));
    expect(await commit(move(2, 12))).toBe(false);
    expect(useGraphHistory().canUndo.value).toBe(false);
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'graphTools.feedback.saveFailed' }));
  });

  it('inscrit l’action et propose de l’annuler, sauf en silence', async () => {
    await commit(move(2, 12), { silent: true });
    expect(mockNotify).not.toHaveBeenCalled();
    await commit(move(2, 14));
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(useGraphHistory().entries.value).toHaveLength(2);
  });

  it('les annotations suivent le relevé et reviennent avec lui', async () => {
    mockState.protocol.sharedState.currentProtocol._items = [{ id: 'lieu', type: 'category', name: 'Lieu', children: [] }];
    const item = { id: 'a1', kind: 'note', at: at(10).getTime(), text: 'Ici', row: { categoryId: 'lieu', category: 'Lieu' } };
    open({ chronicleType: 'direct', ...CONSENT, annotations: { v: 1, visible: true, items: [item] } });
    await commit(move(2, 12), {
      follow: [{ kind: 'move', categoryId: 'lieu', fromMs: at(10).getTime(), toMs: at(12).getTime() }],
    });
    expect(meta().annotations.items[0].at).toBe(at(12).getTime());
    expect(await useGraphHistory().undo()).toBe(true);
    expect(meta().annotations.items[0].at).toBe(at(10).getTime());
    expect(rows()[1]).toBe('data:Salon@10');
  });

  it('refusé pendant un enregistrement et en lecture seule', async () => {
    mockState.sharedState.isPlaying = true;
    expect(await commit(move(2, 12))).toBe(false);
    mockState.sharedState.isPlaying = false;
    mockState.sharedState.readOnlyObservation = { id: observationId };
    expect(await commit(move(2, 12))).toBe(false);
    expect(calls).toEqual([]);
  });

  it('un geste fait pendant une écriture est planifié sur son résultat', async () => {
    const seen: string[] = [];
    const later = (seconds: number): ReadingsBatchPlanner => () => {
      seen.push(rows()[1]);
      const operations = move(2, seconds);
      return { operations, summary: summarizeBatch('move-mark', operations) };
    };
    open({ chronicleType: 'manual', entryMode: 'manual' });
    await Promise.all([write(later(12)), write(later(14))]);
    expect(seen).toEqual(['data:Salon@10', 'data:Salon@12']);
    expect(rows()[1]).toBe('data:Salon@14');
  });

  it('les saisies en attente sont enregistrées avant de planifier', async () => {
    const order: string[] = [];
    mockState.readings.methods.settleReadings.mockImplementation(async () => { order.push('enregistre'); });
    await write(() => { order.push('planifie'); return null; });
    expect(order).toEqual(['enregistre', 'planifie']);
    mockState.readings.methods.settleReadings.mockRejectedValue(new Error('hors ligne'));
    expect(await commit(move(2, 12))).toBe(false);
    expect(messages()).toEqual(['graphTools.feedback.saveFailed']);
  });

  it('chronique changée avant son tour : rien n’est planifié ni écrit', async () => {
    const plan = jest.fn(() => null);
    const written = write(plan);
    open();
    expect(await written).toEqual({ ok: false, entryId: null });
    expect(plan).not.toHaveBeenCalled();
  });

  it('chronique changée pendant l’écriture : pas d’action dans l’historique de la suivante', async () => {
    mockState.readings.methods.applyReadingsBatch.mockImplementationOnce(async () => { open(); return { createdRefs: {} }; });
    await commit(move(2, 12));
    expect(useGraphHistory().entries.value).toHaveLength(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('réponse perdue : la copie que le serveur a reçue est reprise, jamais remplacée', async () => {
    mockUpdate.mockRejectedValueOnce(new Error('réponse perdue'));
    expect(await commit(move(2, 12))).toBe(false);
    const received = { v: 1, frozenAt: '2026-12-24T10:00:00.000Z', readings: [] };
    // Encore hors ligne : on ne sait toujours pas, rien n'est écrit.
    mockFindOne.mockRejectedValueOnce(new Error('hors ligne'));
    expect(await commit(move(2, 12))).toBe(false);
    mockFindOne.mockResolvedValueOnce({ meta: { originalReadings: received } });
    mockUpdate.mockClear();
    expect(await commit(move(2, 12))).toBe(true);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(meta().originalReadings).toEqual(received);
  });

  it('écriture non reçue : la copie est refaite', async () => {
    mockUpdate.mockRejectedValueOnce(new Error('hors ligne'));
    await commit(move(2, 12));
    expect(await commit(move(2, 12))).toBe(true);
    expect(mockFindOne).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['meta:originalReadings', 'lot']);
  });
});

describe('recul du Début', () => {
  const moveStart = (seconds: number) => () => {
    mockState.readings.sharedState.currentReadings = mockState.readings.sharedState.currentReadings
      .map((reading) => (reading.type === 'start' ? { ...reading, dateTime: at(seconds) } : reading));
  };
  const action = async (operations: ReadingBatchOperation[]) =>
    (await write(() => ({ operations, summary: summarizeBatch('move-mark', operations) }))).entryId;

  it('annulé avec l’action qui l’a demandé', async () => {
    const entryId = await action(move(2, 5));
    await useReadingsBatch().withStartMove(entryId, moveStart(3));
    expect(useGraphHistory().entries.value).toHaveLength(1);
    await useGraphHistory().undo();
    expect(rows().slice(0, 2)).toEqual(['start:Début@0', 'data:Salon@10']);
  });

  it('une autre action a suivi : il a sa propre entrée', async () => {
    const entryId = await action(move(2, 5));
    await commit(move(3, 22));
    await useReadingsBatch().withStartMove(entryId, moveStart(3));
    const history = useGraphHistory();
    expect(history.entries.value.map(({ label }) => label.code)).toEqual(['move-mark', 'move-mark', 'start-move']);
    await history.undo();
    expect(rows().slice(0, 3)).toEqual(['start:Début@0', 'data:Salon@5', 'data:Terrasse@22']);
  });

  it('sans action (rien à écrire) : il a sa propre entrée', async () => {
    expect(await action([])).toBeNull();
    await useReadingsBatch().withStartMove(null, moveStart(3));
    expect(useGraphHistory().entries.value.map(({ label }) => label.code)).toEqual(['start-move']);
  });

  it('refusé par `move` : aucune entrée', async () => {
    await useReadingsBatch().withStartMove(null, () => undefined);
    expect(useGraphHistory().entries.value).toHaveLength(0);
  });
});

describe('annotations en retard sur un pas d’historique', () => {
  const annotated = async () => {
    mockState.protocol.sharedState.currentProtocol._items = [{ id: 'lieu', type: 'category', name: 'Lieu', children: [] }];
    const item = { id: 'a1', kind: 'note', at: at(10).getTime(), text: 'Ici', row: { categoryId: 'lieu', category: 'Lieu' } };
    open({ chronicleType: 'manual', entryMode: 'manual', annotations: { v: 1, visible: true, items: [item] } });
    await commit(move(2, 12), {
      follow: [{ kind: 'move', categoryId: 'lieu', fromMs: at(10).getTime(), toMs: at(12).getTime() }],
    });
    calls.length = 0;
    mockNotify.mockClear();
  };
  const annotationAt = () => new Date(meta().annotations.items[0].at).getUTCSeconds();
  afterEach(async () => { open(); await idle(); });

  it('le pas est fait, le message le dit, l’écriture suivante la rejoue d’abord', async () => {
    await annotated();
    mockUpdate.mockRejectedValueOnce(new Error('hors ligne'));
    const history = useGraphHistory();
    expect(await history.undo()).toBe(true);
    expect([rows()[1], annotationAt()]).toEqual(['data:Salon@10', 12]);
    expect(messages()).toEqual(['graphTools.history.annotationsDelayed.undo']);
    expect(await history.redo()).toBe(true);
    // Annulation rejouée, relevés rétablis, annotations rétablies.
    expect(calls).toEqual(['lot', 'meta:annotations', 'lot', 'meta:annotations']);
    expect([rows()[1], annotationAt()]).toEqual(['data:Salon@12', 12]);
  });

  it('tant qu’elle échoue, rien d’autre ne part', async () => {
    await annotated();
    mockUpdate.mockRejectedValue(new Error('hors ligne'));
    const history = useGraphHistory();
    await history.undo();
    calls.length = 0;
    expect(await history.redo()).toBe(false);
    expect(await commit(move(3, 22))).toBe(false);
    expect(calls).toEqual([]);
    expect(messages().slice(1)).toEqual(Array(2).fill('graphTools.history.annotationsPending'));
    expect(history.canRedo.value).toBe(true);
  });

  it('rejouée au retour du réseau', async () => {
    await annotated();
    mockUpdate.mockRejectedValueOnce(new Error('hors ligne'));
    await useGraphHistory().undo();
    window.dispatchEvent(new Event('online'));
    await idle();
    expect(annotationAt()).toBe(10);
    mockUpdate.mockClear();
    window.dispatchEvent(new Event('online'));
    await idle();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('oubliée au changement de chronique', async () => {
    await annotated();
    mockUpdate.mockRejectedValueOnce(new Error('hors ligne'));
    await useGraphHistory().undo();
    mockUpdate.mockClear();
    open();
    window.dispatchEvent(new Event('online'));
    await idle();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe('historique', () => {
  it('annule et rétablit une à une, même quand un relevé supprimé est recréé', async () => {
    const initial = rows();
    await commit(move(2, 12));
    await commit(remove(2));
    const history = useGraphHistory();
    const done = rows();
    await history.undo();
    expect(rows()[1]).toBe('data:Salon@12');
    // Le relevé recréé a un nouvel identifiant : l'annulation suivante le retrouve.
    await history.undo();
    expect(rows()).toEqual(initial);
    expect(history.canUndo.value).toBe(false);
    await history.redo();
    await history.redo();
    expect(rows()).toEqual(done);
    expect(history.canRedo.value).toBe(false);
  });

  it('tout annuler, annuler jusqu’à une action, puis une action neuve efface la suite', async () => {
    const initial = rows();
    await commit(move(2, 12));
    await commit(move(2, 13));
    await commit(move(2, 14));
    const history = useGraphHistory();
    await history.undoTo(1);
    expect(history.cursor.value).toBe(1);
    expect(rows()[1]).toBe('data:Salon@12');
    await history.redo();
    await history.undoAll();
    expect(rows()).toEqual(initial);
    expect(history.entries.value).toHaveLength(3);
    await commit(move(3, 22));
    expect(history.entries.value).toHaveLength(1);
  });

  it('demandes rapprochées : exécutées dans l’ordre', async () => {
    const history = useGraphHistory();
    await Promise.all([commit(move(2, 12)), commit(move(2, 13)), history.undo(), history.undo()]);
    expect(rows()[1]).toBe('data:Salon@10');
    expect(history.cursor.value).toBe(0);
  });

  it('relevés modifiés ailleurs : rien n’est écrit, l’historique est vidé', async () => {
    await commit(move(2, 12));
    mockState.readings.sharedState.currentReadings = mockState.readings.sharedState.currentReadings
      .map((reading) => (reading.id === 2 ? { ...reading, dateTime: at(15) } : reading));
    const history = useGraphHistory();
    calls.length = 0;
    expect(await history.undo()).toBe(false);
    expect(calls).toEqual([]);
    expect(history.entries.value).toHaveLength(0);
    expect(mockNotify).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'graphTools.history.stale' }));
  });

  it('échec de l’écriture : l’action reste à annuler', async () => {
    await commit(move(2, 12));
    mockState.readings.methods.applyReadingsBatch.mockRejectedValueOnce(new Error('hors ligne'));
    const history = useGraphHistory();
    expect(await history.undo()).toBe(false);
    expect(history.canUndo.value).toBe(true);
    expect(await history.undo()).toBe(true);
  });

  it('un relevé recréé garde sa place parmi ceux du même instant', async () => {
    mockState.readings.sharedState.currentReadings.splice(2, 0, { id: 5, type: 'data', name: 'Cuisine', dateTime: at(10) });
    await commit(remove(2));
    await useGraphHistory().undo();
    const placed = [...mockState.readings.sharedState.currentReadings]
      .sort((a, b) => compareReadingsByTime(a as never, b as never)).map(({ name }) => name);
    expect(placed).toEqual(['Début', 'Salon', 'Cuisine', 'Terrasse', 'Fin']);
  });

  it('vidé au changement de chronique', async () => {
    await commit(move(2, 12));
    open();
    expect(useGraphHistory().entries.value).toHaveLength(0);
  });
});

describe('relevés d’origine', () => {
  it('rétablit en une action, annulable ; la copie reste', async () => {
    const initial = rows();
    await commit(move(2, 12));
    await commit(remove(3));
    const adjusted = rows();
    const original = useOriginalReadings();
    expect(original.diff.value).toMatchObject({ kept: 2 });
    expect(original.diff.value.missing).toHaveLength(2);
    expect(original.diff.value.extra).toHaveLength(1);
    expect(await original.restore()).toBe(true);
    expect(rows()).toEqual(initial);
    expect(original.hasOriginal.value).toBe(true);
    expect(original.diff.value).toMatchObject({ kept: 4, missing: [], extra: [] });
    await useGraphHistory().undo();
    expect(rows()).toEqual(adjusted);
  });

  it('copie abîmée : signalée, jamais remplacée', async () => {
    open({ chronicleType: 'direct', ...CONSENT, originalReadings: 'illisible' });
    const original = useOriginalReadings();
    expect([original.hasOriginal.value, original.snapshot.value, original.canRestore.value]).toEqual([true, null, false]);
    await commit(move(2, 12));
    expect(meta().originalReadings).toBe('illisible');
  });
});

describe('disponibilité', () => {
  const block = () => usePlotEditingAvailability().block.value;

  it('dit pourquoi l’écriture est impossible', () => {
    expect(block()).toBeNull();
    open({ chronicleType: 'direct' });
    expect(block()).toBe('consent');
    mockState.readings.sharedState.currentReadings = [];
    expect(block()).toBe('none');
    mockState.sharedState.startTime = at(0);
    expect(block()).toBe('recording');
    mockState.sharedState.readOnlyObservation = { id: 1 };
    expect(block()).toBe('locked');
    mockState.sharedState.currentObservation = null;
    expect(block()).toBe('none');
  });

  it('saisie manuelle : ni avertissement, ni Début exigé', () => {
    open({ chronicleType: 'manual', entryMode: 'manual' });
    mockState.readings.sharedState.currentReadings = [];
    expect(block()).toBeNull();
  });
});

describe('outils', () => {
  it('outil par défaut selon le type', () => {
    const { tool } = useGraphTools();
    expect(tool.value).toBe('view');
    open({ chronicleType: 'manual', entryMode: 'manual' });
    expect(tool.value).toBe('adjust');
    mockState.sharedState.readOnlyObservation = { id: 1 };
    expect(tool.value).toBe('view');
  });

  it('Ajuster attend l’avertissement ; refusé, l’outil ne change pas', async () => {
    open({ chronicleType: 'direct' });
    const { tool, selectTool } = useGraphTools();
    mockRequest.mockResolvedValueOnce(null);
    await selectTool('adjust');
    expect(tool.value).toBe('view');
    mockRequest.mockImplementationOnce(async () => {
      Object.assign(mockState.sharedState.currentObservation as Item, { meta: { chronicleType: 'direct', ...CONSENT } });
      return observationId;
    });
    await selectTool('adjust');
    expect(tool.value).toBe('adjust');
  });

  it('chronique changée pendant l’avertissement : l’outil de la nouvelle ne change pas', async () => {
    open({ chronicleType: 'direct' });
    const { tool, selectTool } = useGraphTools();
    mockRequest.mockImplementationOnce(async () => {
      const accepted = observationId;
      open();
      return accepted;
    });
    await selectTool('adjust');
    expect(tool.value).toBe('view');
  });

  it('Annoter reste possible pendant un enregistrement, pas en lecture seule', async () => {
    mockState.sharedState.isPlaying = true;
    const { tool, selectTool, availability } = useGraphTools();
    expect(availability.canAdjust.value).toBe(false);
    await selectTool('annotate');
    expect(tool.value).toBe('annotate');
    mockState.sharedState.readOnlyObservation = { id: 1 };
    expect(tool.value).toBe('view');
  });

  it('attach suit l’outil et le sous-outil, puis se débranche', async () => {
    const setTool = jest.fn();
    const { attach, selectTool, annotationKind } = useGraphTools();
    const detach = attach({ setTool } as never);
    expect(setTool).toHaveBeenLastCalledWith('view', {
      annotationKind: 'note', annotationStyle: { shape: 'frame', color: 'yellow' },
    });
    await selectTool('annotate');
    annotationKind.value = 'zone';
    await nextTick();
    expect(setTool).toHaveBeenLastCalledWith('annotate', {
      annotationKind: 'zone', annotationStyle: { shape: 'band', color: 'yellow' },
    });
    detach();
    setTool.mockClear();
    await selectTool('view');
    await nextTick();
    expect(setTool).not.toHaveBeenCalled();
  });
});
