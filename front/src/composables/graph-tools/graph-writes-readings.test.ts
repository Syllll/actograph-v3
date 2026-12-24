/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 *
 * Écritures du graphe avec les vrais relevés (`use-readings`) et un serveur
 * simulé derrière les appels HTTP : nom vide, saisies à enregistrer d'abord,
 * gestes rapprochés, annotations en échec après les relevés.
 */
import { reactive } from 'vue';
import { summarizeBatch, type ReadingBatchOperation } from '@actograph/core';
import { useReadings } from 'src/composables/use-observation/use-readings';
import { readingService } from 'src/services/observations/reading.service';
import type { IObservation } from 'src/services/observations/interface';
import { runGraphWrite, useGraphHistory } from './use-graph-history';
import { useReadingsBatch, type ReadingsBatchPlanner } from './use-readings-batch';

type Item = Record<string, any>;
let mockServer: Item[] = [];
const calls: string[] = [];
let nextId = 100;

const mockUpdate = jest.fn();
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, d: String, te: () => true }) }));
jest.mock('quasar', () => ({ Notify: { create: () => () => undefined } }));
jest.mock('src/composables/use-window-sync', () => ({
  useWindowSync: () => ({ isOwner: false, canEdit: () => true, isApplyingRemote: () => false, broadcast: jest.fn(), on: jest.fn() }),
}));
jest.mock('src/services/observations/reading.service', () => ({
  readingService: {
    findWithPagination: jest.fn(), createMany: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn(), applyBatch: jest.fn(),
  },
}));
jest.mock('@services/observations/index.service', () => ({
  observationService: { update: (...args: unknown[]) => mockUpdate(...args), findOne: async () => ({ meta: {} }) },
}));
jest.mock('src/platform/runtime', () => ({ isWeb: false }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 24, 10, 0, seconds));
const sharedState = reactive({
  currentObservation: null as Item | null, readOnlyObservation: null, isPlaying: false, startTime: null, elapsedTime: 0,
});
const mockObservation = {
  sharedState,
  isChronometerMode: { value: false },
  protocol: { sharedState: { currentProtocol: { _items: [{ id: 'lieu', type: 'category', name: 'Lieu', children: [] }] } } },
  readings: useReadings({ sharedStateFromObservation: sharedState }),
};
const { methods } = mockObservation.readings;
const readings = () => mockObservation.readings.sharedState.currentReadings;
const shown = () => readings().map(({ name, dateTime }) => `${name}@${new Date(dateTime).getUTCSeconds()}`);
const saved = () => [...mockServer]
  .sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime())
  .map(({ name, dateTime }) => `${name}@${new Date(dateTime).getUTCSeconds()}`);

/** Le serveur : numérote les créations, refuse un relevé inconnu ou sans date. */
const api = jest.mocked(readingService);
const stored = (reading: Item) => ({ ...reading, dateTime: new Date(reading.dateTime).toISOString() });
function runServer() {
  const create = (rows: Item[]) => rows.map((row) => {
    nextId += 1;
    const created = stored({ ...row, id: nextId });
    mockServer.push(created);
    return created;
  });
  const update = (rows: Item[]) => rows.map((row) => {
    const index = mockServer.findIndex(({ id }) => id === row.id);
    if (index < 0) throw new Error(`relevé ${row.id} inconnu`);
    mockServer[index] = { ...mockServer[index], ...stored(row) };
    return mockServer[index];
  });
  const remove = (ids: number[]) => { mockServer = mockServer.filter(({ id }) => !ids.includes(id)); };
  api.findWithPagination.mockImplementation(async () => ({ results: mockServer, count: mockServer.length }) as never);
  api.createMany.mockImplementation(async ({ readings: rows }) => { calls.push('création'); return create(rows); });
  api.updateMany.mockImplementation(async ({ readings: rows }) => { calls.push('modification'); return update(rows); });
  api.deleteMany.mockImplementation(async ({ ids }) => { calls.push('suppression'); remove(ids); });
  api.applyBatch.mockImplementation(async (batch) => {
    calls.push('lot');
    // Laisse passer ce qui a été demandé pendant l'écriture.
    await Promise.resolve();
    remove(batch.delete);
    return { created: create(batch.create), updated: update(batch.update), deletedIds: batch.delete } as never;
  });
}

let observationId = 0;
const open = async (meta: Item = {}) => {
  observationId += 1;
  mockServer = [
    { id: 1, type: 'start', name: 'Début', dateTime: at(0).toISOString(), sortOrder: 0 },
    { id: 2, type: 'data', name: 'Salon', dateTime: at(10).toISOString(), sortOrder: 1 },
    { id: 3, type: 'data', name: 'Terrasse', dateTime: at(20).toISOString(), sortOrder: 2 },
    { id: 4, type: 'stop', name: 'Fin', dateTime: at(30).toISOString(), sortOrder: 3 },
  ];
  sharedState.currentObservation = { id: observationId, mode: 'calendar', meta: { chronicleType: 'manual', entryMode: 'manual', ...meta } };
  await methods.loadReadings(sharedState.currentObservation as IObservation);
  calls.length = 0;
};
const plan = (operations: () => ReadingBatchOperation[], extra: Item = {}): ReadingsBatchPlanner => () => {
  const planned = operations();
  return { operations: planned, summary: summarizeBatch('move-mark', planned), ...extra };
};
const move = (ref: string, seconds: number): ReadingBatchOperation[] =>
  [{ type: 'update', readingId: ref, patch: { dateTime: at(seconds) } }];

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockUpdate.mockImplementation(async () => { calls.push('annotations'); });
  runServer();
  useGraphHistory();
  await open();
});
afterEach(async () => {
  await runGraphWrite(async () => undefined);
  jest.restoreAllMocks();
});

it('un relevé sans nom s’ajuste, s’annule et se recrée', async () => {
  const { commit } = useReadingsBatch();
  await commit(plan(() => [
    { type: 'create', key: 'k', reading: { type: 'data' as never, name: null, dateTime: at(15) } },
  ]));
  const [created] = readings().filter(({ name }) => !name);
  expect(created.id).toEqual(expect.any(Number));
  await commit(plan(() => move(`id:${created.id}`, 16)));
  await commit(plan(() => [{ type: 'delete', readingId: `id:${created.id}` }]));
  const history = useGraphHistory();
  await history.undo();
  expect(shown()).toEqual(['Début@0', 'Salon@10', '@16', 'Terrasse@20', 'Fin@30']);
  await history.undo();
  expect(shown()[2]).toBe('@15');
  await history.undo();
  expect(shown()).toEqual(['Début@0', 'Salon@10', 'Terrasse@20', 'Fin@30']);
  expect(saved()).toEqual(shown());
});

it('une saisie pas encore enregistrée part avant le lot, qui la retrouve sous son identifiant', async () => {
  const added = methods.addReading({ name: 'Cuisine', dateTime: at(25) });
  const { ok } = await useReadingsBatch().commit(plan(() => {
    const reading = readings().find(({ tempId }) => tempId === added.tempId);
    return move(`id:${reading?.id}`, 26);
  }));
  expect(ok).toBe(true);
  expect(calls.indexOf('création')).toBeGreaterThanOrEqual(0);
  expect(calls.indexOf('création')).toBeLessThan(calls.indexOf('lot'));
  expect(saved()).toEqual(['Début@0', 'Salon@10', 'Terrasse@20', 'Cuisine@26', 'Fin@30']);
  await useGraphHistory().undo();
  expect(saved()).toEqual(['Début@0', 'Salon@10', 'Terrasse@20', 'Cuisine@25', 'Fin@30']);
});

it('deux gestes de suite : le second part du résultat du premier', async () => {
  const { commit } = useReadingsBatch();
  const later = plan(() => {
    const [reading] = readings().filter(({ id }) => id === 2);
    return move('id:2', new Date(reading.dateTime).getUTCSeconds() + 2);
  });
  await Promise.all([commit(later), commit(later)]);
  expect(saved()[1]).toBe('Salon@14');
  await useGraphHistory().undo();
  expect(saved()[1]).toBe('Salon@12');
});

it('annulation : relevés écrits, annotations en échec, puis rejouées avant le geste suivant', async () => {
  const row = { categoryId: 'lieu', category: 'Lieu' };
  await open({ annotations: { v: 1, visible: true, items: [{ id: 'a1', kind: 'note', at: at(10).getTime(), text: 'Ici', row }] } });
  const { commit } = useReadingsBatch();
  await commit(plan(() => move('id:2', 12), {
    follow: [{ kind: 'move', categoryId: 'lieu', fromMs: at(10).getTime(), toMs: at(12).getTime() }],
  }));
  mockUpdate.mockRejectedValueOnce(new Error('hors ligne'));
  expect(await useGraphHistory().undo()).toBe(true);
  expect(saved()[1]).toBe('Salon@10');
  calls.length = 0;
  await commit(plan(() => move('id:3', 22)));
  expect(calls.filter((call) => call !== 'modification')).toEqual(['annotations', 'lot']);
  expect(mockUpdate.mock.lastCall?.[1].meta.annotations.items[0].at).toBe(at(10).getTime());
});

it('une saisie faite sous un identifiant provisoire reste annulable après une synchronisation', async () => {
  // Début posé localement, puis reculé avant d'avoir son identifiant.
  await methods.applyReadingsBatch([{ type: 'delete', readingId: 'id:1' }]);
  const start = methods.addReading({ name: 'Début', type: 'start' as never, dateTime: at(5) });
  await useReadingsBatch().withStartMove(null, () => {
    methods.updateReading({ tempId: start.tempId }, { dateTime: at(1) });
  });
  await methods.settleReadings();
  await useReadingsBatch().commit(plan(() =>
    [{ type: 'delete', readingId: `id:${readings()[0].id}` }]));
  const history = useGraphHistory();
  expect(await history.undo()).toBe(true);
  expect(await history.undo()).toBe(true);
  expect(shown()[0]).toBe('Début@5');
});
