/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 *
 * Outil Ajuster branché sur un moteur simulé : cibles, gestes, touchers.
 * Les règles du cœur (`buildAdjustModel`, `planAdjust`) sont les vraies.
 */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, reactive, ref } from 'vue';
import { useGraphAdjusting } from './use-graph-adjusting';

type Item = Record<string, any>;

const T0 = Date.parse('2026-12-24T10:00:00.000Z');
const at = (seconds: number) => T0 + seconds * 1000;
const observable = (name: string) => ({ id: `o-${name}`, name, type: 'observable' });
const PROTOCOL = {
  id: 1,
  _items: [
    { id: 'lieu', name: 'Lieu', type: 'category', action: 'continuous', children: ['A', 'B', 'C'].map(observable) },
    { id: 'evt', name: 'Événements', type: 'category', action: 'discrete', children: ['X', 'Y'].map(observable) },
  ],
};
/** Identifiants 1, 2, 3… : A de 2 à 5, B de 5 à 8, C jusqu'à la fin, X à 6. */
const ROWS: Array<[number, string, string]> = [
  [0, 'start', ''], [2, 'data', 'A'], [5, 'data', 'B'], [6, 'data', 'X'], [8, 'data', 'C'], [20, 'stop', ''],
];
const readingsOf = (rows: typeof ROWS) => rows.map(([seconds, type, name], index) => ({
  id: index + 1, type, name: name || null, description: null, dateTime: new Date(at(seconds)), sortOrder: null,
}));

const mockObservation = reactive({
  sharedState: { currentObservation: null as Item | null },
  protocol: { sharedState: { currentProtocol: null as Item | null } },
  readings: { sharedState: { currentReadings: [] as Item[] } },
  isChronometerMode: { value: false },
});
const mockTool = ref('adjust');
const mockEnabled = ref(true);
/** Lots planifiés et acceptés. */
const mockCommit = jest.fn();
const mockDisabled = ref(0);
const mockTimeKind = { value: 'calendar' };
const mockNotify = jest.fn();
const mockAskDialog = jest.fn();
const mockRangeEditing = { editRange: jest.fn(), openEditor: jest.fn() };
const mockEventPanel = { create: jest.fn(), edit: jest.fn(), close: jest.fn() };

jest.mock('@actograph/graph', () => ({ DENSE_ZOOM_FACTOR: 4 }));
jest.mock('quasar', () => ({ Notify: { create: (...args: unknown[]) => mockNotify(...args) } }));
jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, params?: Item) => (params ? `${key}:${JSON.stringify(params)}` : key), te: () => false }),
}));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('./use-graph-tools', () => ({
  useGraphTools: () => ({ tool: mockTool, availability: { enabled: mockEnabled }, disabledTargetCount: mockDisabled }),
}));
jest.mock('./use-readings-batch', () => ({
  useReadingsBatch: () => ({
    commit: async (plan: () => unknown) => {
      const action = plan();
      return { ok: action !== null && await mockCommit(action), entryId: null };
    },
  }),
}));
jest.mock('src/composables/use-range-editing', () => ({
  RANGE_EDITING_PRESENTER: Symbol('presenter'),
  dialogRangeEditingPresenter: { confirm: jest.fn() },
  useRangeEditing: () => ({
    ...mockRangeEditing,
    timeKind: mockTimeKind, timeZone: { value: 'UTC' }, durationOrigin: { value: null },
  }),
}));
jest.mock('src/composables/use-event-panel', () => ({ useEventPanel: () => mockEventPanel }));
jest.mock('src/composables/use-range-duration', () => ({ useRangeDuration: () => ({ formatRangeDuration: { value: () => '3 s' } }) }));
jest.mock('src/utils/dialog-promise', () => ({ askDialog: (...args: unknown[]) => mockAskDialog(...args) }));
jest.mock('@components/graph-tools/AdjustSegmentMenu.vue', () => ({ __esModule: true, default: {} }));

function fakePixiApp() {
  const listeners = new Map<string, Set<(event: any) => unknown>>();
  return {
    events: {
      on: (event: string, fn: (event: any) => unknown) => {
        listeners.set(event, (listeners.get(event) ?? new Set()).add(fn));
      },
      off: (event: string, fn: (event: any) => unknown) => { listeners.get(event)?.delete(fn); },
    },
    emit: async (event: string, payload: unknown) => {
      listeners.get(event)?.forEach((fn) => fn(payload));
      await flushPromises();
    },
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
    setAdjustTargets: jest.fn(),
    setAdjustOptions: jest.fn(),
    clearAdjustPreview: jest.fn(),
    getAdjustScreenTargets: jest.fn(() => []),
    getMsPerPixel: () => 10,
    getZoomLevel: jest.fn(() => 1),
    isViewMoved: jest.fn(() => false),
    getAxisStretch: jest.fn(() => ({ x: 1, y: 1 })),
    getTimeFit: jest.fn(() => ({ whole: true, stretchX: 1 })),
    fitView: jest.fn(async () => undefined),
    hitTestAtClient: jest.fn((): Item | null => null),
    hitTestEventAt: jest.fn((): Item | null => null),
  };
}

let app: ReturnType<typeof fakePixiApp>;
let detach: () => void;
let redraw: () => void;
const setRange = jest.fn();
const stopRedraw = jest.fn();

function attachAdjusting() {
  mount(defineComponent({
    setup() {
      const adjusting = useGraphAdjusting({
        onBeforeRedraw: (prepare) => { redraw = prepare; return stopRedraw; },
        timeRange: { shown: () => null, data: () => ({ startMs: at(0), endMs: at(20) }), set: setRange },
      });
      detach = adjusting.attach(app as never);
      return () => h('div');
    },
  }));
}

const client = { x: 100, y: 50 };
const anchor = { clientX: 100, clientY: 50 };
const tap = (target: Item) => app.emit('adjustTap', { target, client });
/** Réponse du menu ; rend ce que le menu proposait. */
const choose = (choice: Item | null) => mockAskDialog.mockResolvedValueOnce(choice);
const menuProps = () => mockAskDialog.mock.calls[0][0].componentProps;
const optionNames = (kind: string) =>
  menuProps().sections.find((section: Item) => section.kind === kind)?.options.map((option: Item) => option.name);
const lastPlan = () => mockCommit.mock.calls[0][0];

beforeEach(() => {
  jest.clearAllMocks();
  mockAskDialog.mockReset().mockResolvedValue(null);
  mockCommit.mockResolvedValue(true);
  mockTimeKind.value = 'calendar';
  mockTool.value = 'adjust';
  mockEnabled.value = true;
  mockObservation.sharedState.currentObservation = { id: 7, mode: 'calendar', meta: { chronicleType: 'direct' } };
  mockObservation.protocol.sharedState.currentProtocol = PROTOCOL;
  mockObservation.readings.sharedState.currentReadings = readingsOf(ROWS);
  app = fakePixiApp();
  attachAdjusting();
});
afterEach(() => {
  detach();
  delete (window as Item).__ACTOGRAPH_E2E__;
});

describe('cibles données au moteur', () => {
  it('poussées dans l’outil Ajuster, retirées hors de l’outil ou sans droit d’écrire', async () => {
    expect(app.setAdjustTargets).toHaveBeenCalledTimes(1);
    expect(app.setAdjustTargets.mock.lastCall[0].marks.map((mark: Item) => mark.id))
      .toEqual(expect.arrayContaining(['id:2', 'id:3', 'id:4', 'id:5']));
    mockTool.value = 'view';
    await flushPromises();
    expect(app.setAdjustTargets).toHaveBeenLastCalledWith(null);
    mockTool.value = 'adjust';
    await flushPromises();
    expect(app.setAdjustTargets.mock.lastCall[0]).not.toBeNull();
    mockEnabled.value = false;
    await flushPromises();
    expect(app.setAdjustTargets).toHaveBeenLastCalledWith(null);
  });

  it('redessin : redonnées seulement si elles ont changé (un geste en cours n’est pas interrompu)', () => {
    redraw();
    expect(app.setAdjustTargets).toHaveBeenCalledTimes(1);
    mockObservation.readings.sharedState.currentReadings = readingsOf([...ROWS.slice(0, 2), [4, 'data', 'B'], ...ROWS.slice(3)]);
    redraw();
    expect(app.setAdjustTargets).toHaveBeenCalledTimes(2);
  });

  it('débranchement : écouteurs, redessin et compteur remis à zéro', async () => {
    await app.emit('adjustDensity', { disabledCount: 3 });
    expect(mockDisabled.value).toBe(3);
    detach();
    expect(app.listenerCount()).toBe(0);
    expect(stopRedraw).toHaveBeenCalled();
    expect(mockDisabled.value).toBe(0);
  });

  it('accroche à un relevé d’une autre catégorie, dans les 6 pixels', () => {
    const { snapTime } = app.setAdjustOptions.mock.calls[0][0];
    const bounds = { msPerPixel: 10, min: -Infinity, max: Infinity };
    expect(snapTime(at(6) + 50, { ...bounds, categoryId: 'lieu' })).toBe(at(6));
    expect(snapTime(at(8) + 40, { ...bounds, categoryId: 'evt' })).toBe(at(8));
  });

  it('crochet des essais : absent sauf demande', () => {
    expect((window as Item).__ACTOGRAPH_ADJUST_TARGETS__).toBeUndefined();
    detach();
    (window as Item).__ACTOGRAPH_E2E__ = true;
    attachAdjusting();
    expect((window as Item).__ACTOGRAPH_ADJUST_TARGETS__()).toEqual([]);
    detach();
    expect((window as Item).__ACTOGRAPH_ADJUST_TARGETS__).toBeUndefined();
  });
});

describe('dates seules', () => {
  const day = (index: number) => Date.parse(`2026-10-${20 + index}T12:00:00.000Z`);

  // Relevés datés au jour : voir adjust-snap.test.ts.
  it('un relevé horodaté garde une heure même quand la chronique n’affiche que les dates', () => {
    mockTimeKind.value = 'date';
    const { snapTime } = app.setAdjustOptions.mock.calls[0][0];
    const context = { msPerPixel: 1000, categoryId: 'lieu' };
    expect(snapTime(at(6), { ...context, fromMs: at(5), min: at(2) + 1, max: at(8) - 1 })).toBe(at(6));
  });

  it('un état déplacé change de jour civil', async () => {
    mockTimeKind.value = 'date';
    mockObservation.readings.sharedState.currentReadings = [
      [0, 'start', ''], [1, 'data', 'A'], [2, 'data', 'B'], [9, 'data', 'C'], [12, 'stop', ''],
    ].map(([index, type, name], id) => ({ id: id + 1, type, name: name || null, dateTime: new Date(day(index as number)) }));
    // Un peu plus de deux jours : deux jours civils, à la même heure.
    await app.emit('adjustDrop', { gesture: 'move-segment', id: 'id:3', deltaMs: 2 * 86_400_000 + 3_600_000 });
    const [first] = lastPlan().operations;
    expect(first.patch.dateTime).toEqual(new Date(day(4)));
  });
});

describe('glisser', () => {
  it.each([
    ['un changement', { gesture: 'move-mark', id: 'id:3', toMs: at(6) }, 'move-mark', 1],
    ['un état entier', { gesture: 'move-segment', id: 'id:3', deltaMs: 1000 }, 'move-segment', 2],
    ['vers un autre observable', { gesture: 'change-observable', id: 'id:3', observableName: 'C' }, 'change-observable', null],
  ])('%s : une action écrite, l’aperçu reste jusqu’au redessin', async (_label, drop, code, updated) => {
    await app.emit('adjustDrop', drop);
    expect(mockCommit).toHaveBeenCalledTimes(1);
    expect(lastPlan().summary.code).toBe(code);
    if (updated !== null) expect(lastPlan().summary.counts.updated).toBe(updated);
    expect(app.clearAdjustPreview).not.toHaveBeenCalled();
  });

  it('planifié sur les relevés du moment de l’écriture, le relevé retrouvé sous son nouvel identifiant', async () => {
    const [first, second, third, ...rest] = readingsOf(ROWS);
    mockObservation.readings.sharedState.currentReadings =
      [first, second, { ...third, id: 40, tempId: 'k' }, ...rest];
    await app.emit('adjustDrop', { gesture: 'move-mark', id: 'tmp:k', toMs: at(6) });
    expect(lastPlan().operations).toEqual([{ type: 'update', readingId: 'id:40', patch: { dateTime: new Date(at(6)) } }]);
  });

  it('refusé : rien d’écrit, la raison affichée, l’aperçu effacé', async () => {
    await app.emit('adjustDrop', { gesture: 'move-mark', id: 'id:3', toMs: at(12) });
    expect(mockCommit).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledWith({ type: 'warning', message: 'graphTools.refused.out-of-bounds' });
    expect(app.clearAdjustPreview).toHaveBeenCalledTimes(1);
  });

  it('écriture échouée ou outil quitté : l’aperçu effacé', async () => {
    mockCommit.mockResolvedValue(false);
    await app.emit('adjustDrop', { gesture: 'move-mark', id: 'id:3', toMs: at(6) });
    expect(app.clearAdjustPreview).toHaveBeenCalledTimes(1);
    mockCommit.mockClear();
    mockEnabled.value = false;
    await app.emit('adjustDrop', { gesture: 'move-mark', id: 'id:3', toMs: at(6) });
    expect(mockCommit).not.toHaveBeenCalled();
    expect(app.clearAdjustPreview).toHaveBeenCalledTimes(2);
  });
});

describe('toucher : menu', () => {
  it('fermer le menu n’écrit rien', async () => {
    await tap({ kind: 'segment', id: 'id:3', timeMs: at(6.5) });
    expect(menuProps()).toMatchObject({ heading: 'B', client });
    expect(menuProps().actions.map((action: Item) => action.kind)).toEqual(['delete', 'exact']);
    expect(mockCommit).not.toHaveBeenCalled();
    expect(mockRangeEditing.editRange).not.toHaveBeenCalled();
  });

  it.each([
    [{ kind: 'replace', observableName: 'A' }, 'change-observable'],
    [{ kind: 'switch', observableName: 'C' }, 'switch-from'],
    [{ kind: 'delete' }, 'delete-segment'],
  ])('sur un état, %j écrit %s', async (choice, code) => {
    choose(choice);
    await tap({ kind: 'segment', id: 'id:3', timeMs: at(6.5) });
    expect(optionNames('replace')).not.toContain('B');
    expect(mockCommit).toHaveBeenCalledTimes(1);
    expect(lastPlan().summary.code).toBe(code);
  });

  it('sur la poignée d’un état : pas de « à partir de »', async () => {
    await tap({ kind: 'mark', id: 'id:3' });
    expect(menuProps().heading).toBe('B');
    expect(optionNames('switch')).toBeUndefined();
  });

  it('dates exactes : ouvre l’éditeur de l’écran, sans écrire', async () => {
    choose({ kind: 'exact' });
    await tap({ kind: 'segment', id: 'id:3', timeMs: at(6.5) });
    expect(mockRangeEditing.editRange).toHaveBeenCalledWith(expect.objectContaining({ id: 'id:3' }), { anchor });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it('sur un événement : supprimer ou corriger sa date', async () => {
    choose({ kind: 'delete' });
    await tap({ kind: 'mark', id: 'id:4' });
    expect(lastPlan().summary.code).toBe('delete-event');
    choose({ kind: 'exact' });
    await tap({ kind: 'mark', id: 'id:4' });
    expect(mockEventPanel.edit).toHaveBeenCalledWith('evt', 'id:4', anchor);
  });

  it('sur un trait d’événement, loin de son repère : c’est cet événement', async () => {
    app.hitTestEventAt.mockReturnValue({ readingId: 4, readingTempId: null, categoryId: 'evt', observableName: 'X', timeMs: at(6) });
    await tap({ kind: 'none' });
    expect(menuProps().heading).toBe('X');
  });

  it('sur une ligne vide : ajoute, l’observable touché en premier', async () => {
    choose({ kind: 'add', observableName: 'Y' });
    await tap({ kind: 'row', categoryId: 'evt', observableName: 'Y', timeMs: at(10) });
    expect(optionNames('add')).toEqual(['Y', 'X']);
    expect(lastPlan().summary.code).toBe('add-event');
  });

  it('sur une ligne, hors séance : dit pourquoi, sans menu', async () => {
    await tap({ kind: 'row', categoryId: 'evt', observableName: 'X', timeMs: at(40) });
    expect(mockAskDialog).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledWith({ type: 'warning', message: 'graphTools.refused.out-of-bounds' });
  });

  it('dans le vide : rien', async () => {
    await tap({ kind: 'none' });
    expect(mockAskDialog).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('chronique changée pendant que le menu est ouvert : le choix est ignoré', async () => {
    mockAskDialog.mockImplementationOnce(async () => {
      mockObservation.sharedState.currentObservation = { id: 8, mode: 'calendar', meta: { chronicleType: 'direct' } };
      return { kind: 'delete' };
    });
    await tap({ kind: 'segment', id: 'id:3', timeMs: at(6.5) });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it('un seul menu à la fois', async () => {
    let answer: (value: null) => void = () => undefined;
    mockAskDialog.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await tap({ kind: 'mark', id: 'id:3' });
    await tap({ kind: 'mark', id: 'id:2' });
    expect(mockAskDialog).toHaveBeenCalledTimes(1);
    answer(null);
    await flushPromises();
    await tap({ kind: 'mark', id: 'id:2' });
    expect(mockAskDialog).toHaveBeenCalledTimes(2);
  });
});

describe('toucher : points trop rapprochés', () => {
  it('« Agrandir ici » demande une période quatre fois plus courte autour du point', async () => {
    choose({ kind: 'zoom' });
    await tap({ kind: 'dense', id: 'id:4' });
    expect(menuProps().actions.map((action: Item) => action.kind)).toEqual(['zoom']);
    expect(setRange).toHaveBeenCalledWith({ startMs: at(3.5), endMs: at(8.5) });
    expect(app.fitView).not.toHaveBeenCalled();
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it('avec la loupe : part de ce qui est visible, puis remet la vue à plat', async () => {
    app.getZoomLevel.mockReturnValue(2);
    app.isViewMoved.mockReturnValue(true);
    choose({ kind: 'zoom' });
    await tap({ kind: 'dense', id: 'id:4' });
    expect(setRange).toHaveBeenCalledWith({ startMs: at(4.75), endMs: at(7.25) });
    expect(app.fitView).toHaveBeenCalledTimes(1);
  });

  it('avec un temps étiré au-delà de la vue : part de ce qui est visible, puis recadre', async () => {
    app.getAxisStretch.mockReturnValue({ x: 2, y: 1 });
    app.getTimeFit.mockReturnValue({ whole: false, stretchX: 2 });
    choose({ kind: 'zoom' });
    await tap({ kind: 'dense', id: 'id:4' });
    expect(setRange).toHaveBeenCalledWith({ startMs: at(4.75), endMs: at(7.25) });
    expect(app.fitView).toHaveBeenCalledTimes(1);
  });

  it('au même instant : les dates exactes sont aussi proposées', async () => {
    mockObservation.readings.sharedState.currentReadings =
      readingsOf([...ROWS.slice(0, 3), [5, 'data', 'X'], ...ROWS.slice(4)]);
    choose({ kind: 'exact' });
    await tap({ kind: 'dense', id: 'id:4' });
    expect(menuProps().actions.map((action: Item) => action.kind)).toEqual(['zoom', 'exact']);
    expect(mockEventPanel.edit).toHaveBeenCalledWith('evt', 'id:4', anchor);
  });
});

describe('toucher : éditeur (Parcours, saisie manuelle)', () => {
  beforeEach(() => {
    mockObservation.sharedState.currentObservation = { id: 7, mode: 'calendar', meta: { chronicleType: 'parcours', entryMode: 'manual' } };
  });

  it('état : l’éditeur de l’écran, sans menu', async () => {
    await tap({ kind: 'segment', id: 'id:3', timeMs: at(6.5) });
    expect(mockRangeEditing.editRange).toHaveBeenCalledWith(expect.objectContaining({ id: 'id:3' }), { anchor });
    expect(mockAskDialog).not.toHaveBeenCalled();
  });

  it('ligne vide : saisie d’un état, ou d’un événement', async () => {
    await tap({ kind: 'row', categoryId: 'lieu', observableName: 'A', timeMs: at(12) + 200 });
    expect(mockRangeEditing.openEditor).toHaveBeenCalledWith(
      { categoryId: 'lieu', observableName: 'A', start: new Date(at(12)), end: null }, { anchor });
    await tap({ kind: 'row', categoryId: 'evt', observableName: 'X', timeMs: at(12) });
    expect(mockEventPanel.create).toHaveBeenCalledWith('evt', new Date(at(12)), anchor, 'X');
  });

  it('juste à côté d’un trait, sur sa ligne : cet état, pas un ajout', async () => {
    app.hitTestAtClient.mockReturnValue({
      categoryId: 'lieu', continuous: true, observableName: 'B', timeMs: at(6),
      range: { startReadingId: 3, startReadingTempId: null, startMs: at(5), observableName: 'B' },
    });
    await tap({ kind: 'row', categoryId: 'lieu', observableName: 'B', timeMs: at(6) });
    expect(mockRangeEditing.editRange).toHaveBeenCalledWith(expect.objectContaining({ id: 'id:3' }), { anchor });
    expect(mockRangeEditing.openEditor).not.toHaveBeenCalled();
  });

  it('points trop rapprochés : le menu « Agrandir ici », comme ailleurs', async () => {
    await tap({ kind: 'dense', id: 'id:4' });
    expect(mockAskDialog).toHaveBeenCalledTimes(1);
  });
});
