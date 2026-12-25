/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { reactive } from 'vue';
import { buildChronicleCreation } from '@actograph/core';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import { setObservationMutationBlocked } from 'src/utils/observation-mutation-guard';
import { CHRONICLE_TYPE_PRESENTATION } from './presentation';
import { useChronicleType } from './use-chronicle-type';

const mockCanEdit = jest.fn((_id?: number | null) => true);
const mockUpdate = jest.fn();
const mockEnsureManualStart = jest.fn();
const mockState = reactive({
  sharedState: {
    currentObservation: null as Record<string, any> | null,
    readOnlyObservation: null as Record<string, any> | null,
    isPlaying: false,
    startTime: null as number | null,
    elapsedTime: 0,
  },
  readings: { sharedState: { currentReadings: [] as unknown[] } },
  methods: {
    updateObservation: (id: number, data: Record<string, unknown>) => mockUpdate(id, data),
    ensureManualStart: (at?: Date) => mockEnsureManualStart(at),
  },
});

jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockState }));
jest.mock('src/composables/use-window-sync', () => ({ useWindowSync: () => ({ canEdit: mockCanEdit }) }));

const direct = (id = 7) => ({ id, name: 'Direct', mode: 'calendar', meta: {} });
const chronometer = () => ({ id: 7, name: 'Chrono', mode: 'chronometer', meta: {} });

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdate.mockImplementation(async (_id: number, data: Record<string, any>) => {
    const current = mockState.sharedState.currentObservation;
    mockState.sharedState.currentObservation = { ...current, ...data, meta: { ...current?.meta, ...data.meta } };
  });
  Object.assign(mockState.sharedState, {
    currentObservation: direct(), readOnlyObservation: null, isPlaying: false, startTime: null, elapsedTime: 0,
  });
  mockState.readings.sharedState.currentReadings = [];
});

describe('type de la chronique ouverte', () => {
  it('suit la chronique', () => {
    const { type, presentation } = useChronicleType();
    expect(type.value).toBe('direct');
    mockState.sharedState.currentObservation = { id: 8, ...buildChronicleCreation('parcours') };
    expect(type.value).toBe('parcours');
    expect(presentation.value).toBe(CHRONICLE_TYPE_PRESENTATION.parcours);
    mockState.sharedState.currentObservation = null;
    expect(type.value).toBeNull();
    expect(presentation.value).toBeNull();
  });
});

describe('planConversion', () => {
  it('lit relevés et enregistrement dans l’état partagé', () => {
    const { planConversion } = useChronicleType();
    expect(planConversion('chronometer')?.allowed).toBe(true);
    mockState.readings.sharedState.currentReadings = [{}];
    expect(planConversion('chronometer')?.blockers).toEqual(['timeBasisHasReadings']);
    expect(planConversion('manual')?.allowed).toBe(true);
    // En pause : la session reste ouverte.
    mockState.sharedState.startTime = 1;
    expect(planConversion('manual')?.blockers).toEqual(['entryWhileRecording']);
  });

  it('joindre une vidéo : possible avec des relevés, plus une fois du temps écoulé', () => {
    mockState.sharedState.currentObservation = chronometer();
    mockState.readings.sharedState.currentReadings = [{}];
    const { planConversion } = useChronicleType();
    expect(planConversion('video')).toMatchObject({ allowed: true, needsVideoFile: true });
    mockState.sharedState.elapsedTime = 3;
    expect(planConversion('video')?.blockers).toEqual(['videoRecordingStarted']);
  });

  it('le Début automatique d’une saisie manuelle ne compte pas comme un relevé', () => {
    mockState.sharedState.currentObservation = { id: 7, ...buildChronicleCreation('manual') };
    mockState.readings.sharedState.currentReadings = [{ type: 'start' }];
    const { planConversion } = useChronicleType();
    expect(planConversion('chronometer')?.allowed).toBe(true);
    mockState.readings.sharedState.currentReadings = [{ type: 'start' }, { type: 'data' }];
    expect(planConversion('chronometer')?.blockers).toEqual(['timeBasisHasReadings', 'entryToLiveHasReadings']);
    expect(planConversion('direct')?.blockers).toEqual(['entryToLiveHasReadings']);
    // En direct, un Début a bien été enregistré.
    mockState.sharedState.currentObservation = direct();
    mockState.readings.sharedState.currentReadings = [{ type: 'start' }];
    expect(planConversion('chronometer')?.blockers).toEqual(['timeBasisHasReadings']);
  });

  it('annonce le Début automatique et la Fin manquante d’après les relevés', () => {
    const { planConversion } = useChronicleType();
    const dateTime = new Date('2026-01-01T10:00:00Z');
    mockState.sharedState.currentObservation = { id: 7, ...buildChronicleCreation('manual') };
    mockState.readings.sharedState.currentReadings = [{ type: 'start', dateTime }];
    expect(planConversion('direct')?.effects).toEqual(['entryToLive', 'automaticStartRemoved']);
    const data = { type: 'data', dateTime: new Date('2026-01-02T10:00:00Z') };
    mockState.readings.sharedState.currentReadings = [{ type: 'start', dateTime }, data];
    expect(planConversion('direct')?.blockers).toEqual(['entryToLiveHasReadings']);
    mockState.sharedState.currentObservation = direct();
    expect(planConversion('manual')?.effects).toContain('endReadingRequired');
    const stop = { type: 'stop', dateTime: new Date('2026-01-03T10:00:00Z') };
    mockState.readings.sharedState.currentReadings = [{ type: 'start', dateTime }, data, stop];
    expect(planConversion('manual')?.effects).toEqual(['entryToManual']);
  });

  it('sans chronique : aucun plan', () => {
    mockState.sharedState.currentObservation = null;
    expect(useChronicleType().planConversion('manual')).toBeNull();
  });
});

describe('convertTo', () => {
  it('envoie mode, vidéo et meta en une requête', async () => {
    const { convertTo, type } = useChronicleType();
    const result = await convertTo('video', { videoPath: '/films/a.mp4' });
    expect(result.status).toBe('done');
    expect(mockUpdate.mock.calls).toEqual([[7, {
      mode: 'chronometer',
      videoPath: '/films/a.mp4',
      meta: { chronicleType: 'video', interface: null, entryMode: null },
    }]]);
    expect(type.value).toBe('video');
  });

  it('n’envoie ni mode ni vidéo s’ils ne changent pas', async () => {
    await useChronicleType().convertTo('manual');
    expect(Object.keys(mockUpdate.mock.calls[0][1])).toEqual(['meta']);
  });

  it('complète une saisie manuelle après la conversion, sur la même chronique seulement', async () => {
    await useChronicleType().convertTo('manual');
    expect(mockEnsureManualStart).toHaveBeenCalledTimes(1);
    expect(mockUpdate.mock.invocationCallOrder[0]).toBeLessThan(mockEnsureManualStart.mock.invocationCallOrder[0]);

    mockState.sharedState.currentObservation = direct();
    mockUpdate.mockImplementationOnce(async () => { mockState.sharedState.currentObservation = direct(8); });
    await useChronicleType().convertTo('manual');
    expect(mockEnsureManualStart).toHaveBeenCalledTimes(1);
  });

  it('refuse sans rien envoyer : règle, fichier manquant, sans chronique, chronique non modifiable', async () => {
    const { convertTo } = useChronicleType();
    expect(await convertTo('direct')).toMatchObject({ status: 'refused', plan: { blockers: ['sameType'] } });
    expect(await convertTo('video')).toMatchObject({ status: 'refused', plan: { needsVideoFile: true } });

    mockState.sharedState.readOnlyObservation = { id: 7 };
    expect(await convertTo('manual')).toMatchObject({ status: 'refused', plan: { allowed: true } });
    mockState.sharedState.readOnlyObservation = null;
    setObservationMutationBlocked(7, true);
    expect((await convertTo('manual')).status).toBe('refused');
    setObservationMutationBlocked(7, false);
    mockCanEdit.mockReturnValueOnce(false);
    expect((await useChronicleType().convertTo('manual')).status).toBe('refused');

    mockState.sharedState.currentObservation = null;
    expect(await convertTo('manual')).toEqual({ status: 'refused', plan: null });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('rend l’erreur de l’API sans changer le type', async () => {
    const failure = new Error('réseau');
    mockUpdate.mockRejectedValueOnce(failure);
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    const { convertTo, type } = useChronicleType();
    expect(await convertTo('manual')).toMatchObject({ status: 'error', error: failure });
    expect(type.value).toBe('direct');
  });

  it('part après les écritures de meta en attente', async () => {
    const order: string[] = [];
    mockUpdate.mockImplementationOnce(async () => { order.push('type'); });
    void observationGraphMetaPersistQueue.schedule(7, { interface: 'full' }, async () => { order.push('meta'); });
    await useChronicleType().convertTo('manual');
    expect(order).toEqual(['meta', 'type']);
  });

  it('refait le plan après l’attente : relevé ajouté ou autre chronique ouverte', async () => {
    const { convertTo } = useChronicleType();
    const waiting = (change: () => void) =>
      void observationGraphMetaPersistQueue.schedule(7, { a: 1 }, async () => { change(); });
    waiting(() => { mockState.readings.sharedState.currentReadings = [{}]; });
    expect(await convertTo('chronometer')).toMatchObject({
      status: 'refused', plan: { blockers: ['timeBasisHasReadings'] },
    });
    mockState.readings.sharedState.currentReadings = [];
    waiting(() => { mockState.sharedState.currentObservation = direct(8); });
    expect((await convertTo('chronometer')).status).toBe('refused');
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe('annotations et base de temps', () => {
  const zero = Date.parse('1989-02-09T00:00:00.000Z');
  const annotated = (at: number) => ({
    annotations: { v: 1, visible: true, items: [{ id: 'a_1', kind: 'zone', at, to: at + 5000, text: 'Accueil' }] },
  });
  const sentItems = () => mockUpdate.mock.calls[0][1].meta.annotations.items;

  it('vers des durées, les ancrages sont rapportés à l’origine des durées', async () => {
    const at = Date.parse('2026-12-24T10:00:00.000Z');
    mockState.sharedState.currentObservation = { ...direct(), meta: annotated(at) };
    expect((await useChronicleType().convertTo('chronometer')).status).toBe('done');
    expect(sentItems()).toEqual([{ id: 'a_1', kind: 'zone', at: zero, to: zero + 5000, text: 'Accueil' }]);
  });

  it('vers des dates, ils partent de l’instant de la conversion', async () => {
    mockState.sharedState.currentObservation = { ...chronometer(), meta: annotated(zero + 2000) };
    expect((await useChronicleType().convertTo('direct', { timeBasis: 'calendar' })).status).toBe('done');
    // Le Début automatique est posé au même instant, même après une écriture lente.
    const now: Date = mockEnsureManualStart.mock.calls[0][0];
    expect(sentItems()[0].at).toBe(now.getTime() + 2000);
  });

  it('même base de temps : les annotations ne sont pas réécrites', async () => {
    mockState.sharedState.currentObservation = { ...direct(), meta: annotated(1000) };
    await useChronicleType().convertTo('manual');
    expect(mockUpdate.mock.calls[0][1].meta).not.toHaveProperty('annotations');
  });
});
