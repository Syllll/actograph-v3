/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 *
 * Début automatique et conversions, avec les vrais composables d'observation
 * et de relevés : seuls l'API et le canal entre fenêtres sont simulés.
 */
import { nextTick } from 'vue';
import { buildChronicleCreation, type ChronicleTypeId } from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { observationService } from '@services/observations/index.service';
import { readingService } from '@services/observations/reading.service';
import { ReadingTypeEnum, type IObservation, type IReading } from '@services/observations/interface';
import { CHRONOMETER_T0 } from 'src/utils/chronometer.constants';
import { useChronicleType } from './use-chronicle-type';

const mockBroadcast = jest.fn();
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, d: String }) }));
jest.mock('@services/observations/index.service', () => ({ observationService: { update: jest.fn() } }));
jest.mock('@services/observations/reading.service', () => ({
  readingService: {
    findWithPagination: jest.fn(), createMany: jest.fn(), updateMany: jest.fn(),
    deleteMany: jest.fn(), applyBatch: jest.fn(),
  },
}));
jest.mock('src/composables/use-observation/use-protocol', () => ({
  useProtocol: () => ({ sharedState: { currentProtocol: null }, methods: { loadProtocol: jest.fn() } }),
}));
jest.mock('src/composables/use-window-sync', () => ({
  useWindowSync: () => ({
    isOwner: true, isPopupWindow: false, canEdit: () => true, isApplyingRemote: () => false,
    broadcast: (...args: unknown[]) => mockBroadcast(...args), on: jest.fn(), setObservationId: jest.fn(),
  }),
}));

const api = jest.mocked(readingService);
const observation = useObservation();
const { convertTo, type } = useChronicleType();
const readings = () => observation.readings.sharedState.currentReadings;
const types = () => readings().map((reading) => reading.type);

/** Ce que l'API a enregistré. */
let stored: IReading[] = [];
let nextId = 100;
const log: string[] = [];

const open = async (id: ChronicleTypeId, saved: IReading[] = []) => {
  stored = saved;
  await observation.methods._loadObservation({ id: 7, name: 'Notes', ...buildChronicleCreation(id) } as unknown as IObservation);
};
const start = (dateTime: Date): IReading => ({ id: 1, name: 'Début', type: ReadingTypeEnum.START, dateTime });

beforeEach(() => {
  jest.clearAllMocks();
  log.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  api.findWithPagination.mockImplementation(async () => ({ results: stored, count: stored.length }) as never);
  api.createMany.mockImplementation(async ({ readings: created }) => {
    const rows = created.map((reading) => ({ ...reading, id: nextId++ }));
    stored = [...stored, ...rows] as IReading[];
    return rows as never;
  });
  api.applyBatch.mockImplementation(async (payload) => {
    log.push('suppression');
    stored = stored.filter((reading) => !payload.delete.includes(reading.id as number));
    return { created: [], updated: [], deletedIds: payload.delete };
  });
  jest.mocked(observationService.update).mockImplementation(async (_id, data) => {
    log.push('conversion');
    const current = observation.sharedState.currentObservation as IObservation;
    return { ...data, meta: { ...current.meta, ...data.meta } } as never;
  });
});
afterEach(() => observation.methods.closeObservation());

it('chronomètre vide → Parcours → chronomètre : retour possible, sans relevé', async () => {
  await open('chronometer');
  const there = await convertTo('parcours');
  expect(there).toMatchObject({ status: 'done', plan: { reversible: true } });
  expect(types()).toEqual([ReadingTypeEnum.START]);
  expect(api.applyBatch).not.toHaveBeenCalled();

  expect((await convertTo('chronometer')).status).toBe('done');
  expect(type.value).toBe('chronometer');
  expect(readings()).toEqual([]);
  expect(stored).toEqual([]);
});

it('saisie manuelle neuve → en direct : le premier « Démarrer » pose un seul Début', async () => {
  await open('manual', [start(new Date('2026-01-01T10:00:00Z'))]);
  expect((await convertTo('direct')).status).toBe('done');
  expect(log).toEqual(['suppression', 'conversion']);
  observation.timerMethods.startTimer();
  expect(types()).toEqual([ReadingTypeEnum.START]);
  expect(readings()[0].id).toBeUndefined();
});

it('changement de base de temps : le Début est reposé dans la nouvelle base', async () => {
  await open('manual', [start(new Date('2026-01-01T10:00:00Z'))]);
  expect((await convertTo('chronometer')).status).toBe('done');
  expect((await convertTo('manual')).status).toBe('done');
  expect(types()).toEqual([ReadingTypeEnum.START]);
  expect(readings()[0].dateTime).toEqual(CHRONOMETER_T0);
});

it('garde le Début si ni la base ni la saisie ne changent, et tout relevé saisi', async () => {
  const saved = start(new Date('2012-01-01T10:00:00Z'));
  await open('parcours', [saved]);
  expect((await convertTo('manual')).status).toBe('done');
  expect(readings()).toMatchObject([{ id: 1, dateTime: saved.dateTime }]);

  await open('parcours', [saved, { id: 2, name: 'Poste', type: ReadingTypeEnum.DATA, dateTime: new Date('2013-01-01') }]);
  expect(await convertTo('direct')).toMatchObject({ status: 'refused', plan: { blockers: ['entryToLiveHasReadings'] } });
  expect((await convertTo('manual')).status).toBe('done');
  expect(readings().map((reading) => reading.id)).toEqual([1, 2]);
  expect(api.applyBatch).not.toHaveBeenCalled();
});

it('les autres fenêtres reçoivent la suppression comme les autres', async () => {
  await open('manual', [start(new Date('2026-01-01T10:00:00Z'))]);
  await nextTick();
  mockBroadcast.mockClear();
  await convertTo('direct');
  await nextTick();
  expect(mockBroadcast).toHaveBeenCalledWith('state:readings', []);
});

it('suppression refusée : pas de conversion, le Début reste', async () => {
  await open('manual', [start(new Date('2026-01-01T10:00:00Z'))]);
  const failure = new Error('réseau');
  api.applyBatch.mockRejectedValueOnce(failure);
  expect(await convertTo('chronometer')).toMatchObject({ status: 'error', error: failure });
  expect(observationService.update).not.toHaveBeenCalled();
  expect(type.value).toBe('manual');
  expect(readings()).toMatchObject([{ id: 1 }]);
});

it('conversion refusée par l’API après la suppression : le Début est remis à sa date', async () => {
  const dateTime = new Date('2012-01-01T10:00:00Z');
  await open('manual', [start(dateTime)]);
  jest.mocked(observationService.update).mockRejectedValueOnce(new Error('réseau'));
  expect((await convertTo('direct')).status).toBe('error');
  expect(type.value).toBe('manual');
  expect(readings()).toMatchObject([{ name: 'Début', type: ReadingTypeEnum.START, dateTime }]);
});

it('un relevé arrivé pendant la suppression : la conversion est refusée, rien n’est perdu', async () => {
  await open('manual', [start(new Date('2026-01-01T10:00:00Z'))]);
  api.applyBatch.mockImplementationOnce(async (payload) => {
    observation.readings.methods.addReading({ name: 'Poste', dateTime: new Date('2026-02-01T10:00:00Z') });
    return { created: [], updated: [], deletedIds: payload.delete };
  });
  expect(await convertTo('chronometer')).toMatchObject({
    status: 'refused', plan: { blockers: ['timeBasisHasReadings', 'entryToLiveHasReadings'] },
  });
  expect(observationService.update).not.toHaveBeenCalled();
  expect(types()).toEqual([ReadingTypeEnum.START, ReadingTypeEnum.DATA]);
});
