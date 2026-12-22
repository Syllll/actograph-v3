/** @jest-environment jsdom */
import { useReadings } from '../composables/use-observation/use-readings';
import { readingService } from '../services/observations/reading.service';
import { IObservation, IReading, ObservationModeEnum, ReadingTypeEnum } from '../services/observations/interface';
import {
  planRangeEdit,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  readingsToRanges,
  type IProtocolItem,
  type IReading as ICoreReading,
} from '@actograph/core';

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, d: String }) }));
jest.mock('../services/observations/reading.service', () => ({
  readingService: {
    findWithPagination: jest.fn(), createMany: jest.fn(), updateMany: jest.fn(),
    deleteMany: jest.fn(), applyBatch: jest.fn(),
  },
}));
jest.mock('../composables/use-window-sync', () => ({
  useWindowSync: () => ({ isOwner: false, isApplyingRemote: () => false, broadcast: jest.fn(), on: jest.fn() }),
}));

/** Parcours inventé : une catégorie à fin explicite. */
const END = 'Fin · Poste';
const protocol: IProtocolItem[] = [{
  id: 'poste', name: 'Poste', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Continuous,
  meta: { explicitEnd: true },
  children: [
    { id: 'a', name: 'Cheffe', type: ProtocolItemTypeEnum.Observable },
    { id: 'b', name: 'Adjointe', type: ProtocolItemTypeEnum.Observable },
    { id: 'end', name: END, type: ProtocolItemTypeEnum.Observable, meta: { role: 'stateEnd' } },
  ],
}];
const day = (n: number) => new Date(Date.UTC(2020, 0, n, 11));
const api = jest.mocked(readingService);
const state = { currentObservation: { id: 7, mode: ObservationModeEnum.Calendar }, currentDate: null, elapsedTime: 0 };
const { methods, sharedState } = useReadings({ sharedStateFromObservation: state });
const row = (id: number, name: string, date: Date): IReading => ({ id, name, type: ReadingTypeEnum.DATA, dateTime: date });

const load = async (rows: IReading[]) => {
  api.findWithPagination.mockResolvedValue({ results: rows, count: rows.length } as never);
  await methods.loadReadings(state.currentObservation as IObservation);
};

beforeEach(async () => {
  jest.clearAllMocks();
  api.updateMany.mockResolvedValue([]);
  api.createMany.mockResolvedValue([]);
  api.deleteMany.mockResolvedValue(undefined);
  await load([row(1, 'Cheffe', day(1)), row(2, END, day(10))]);
});

const plan = () => {
  const ranges = readingsToRanges(sharedState.currentReadings as unknown as ICoreReading[], protocol);
  const result = planRangeEdit(ranges, {
    categoryId: 'poste', observableName: 'Adjointe', start: day(4), end: day(6),
  });
  if (result.ok || result.kind !== 'conflict') throw new Error('conflit attendu');
  return result.adjustment.operations;
};

describe('applyRangeOperations', () => {
  it('envoie un seul lot et reflète le résultat dans les relevés chargés', async () => {
    api.applyBatch.mockImplementation(async (payload) => ({
      created: payload.create.map((reading, index) => ({
        ...reading, id: 50 + index, description: reading.description ?? undefined,
        dateTime: reading.dateTime.toISOString() as unknown as Date,
      })),
      updated: payload.update.map((reading) => ({
        ...reading, description: reading.description ?? undefined,
        dateTime: reading.dateTime.toISOString() as unknown as Date,
      })),
      deletedIds: payload.delete,
    }));
    await methods.applyRangeOperations(plan());
    expect(api.applyBatch).toHaveBeenCalledTimes(1);
    const payload = api.applyBatch.mock.calls[0][0];
    expect(payload.observationId).toBe(7);
    expect(payload.create.map((reading) => [reading.name, reading.dateTime])).toEqual([
      ['Adjointe', day(4)], ['Cheffe', day(6)],
    ]);
    expect(sharedState.currentReadings.map((reading) => [reading.name, new Date(reading.dateTime).getTime()]))
      .toEqual([
        ['Cheffe', day(1).getTime()], ['Adjointe', day(4).getTime()],
        ['Cheffe', day(6).getTime()], [END, day(10).getTime()],
      ]);
    expect(sharedState.currentReadings.every((reading) => reading.dateTime instanceof Date)).toBe(true);
    // Les créations sont connues comme persistées : pas de second envoi.
    await methods.synchronizeReadings();
    expect(api.createMany).not.toHaveBeenCalled();
    expect(api.deleteMany).not.toHaveBeenCalled();
  });

  it('ne modifie rien localement si le lot échoue', async () => {
    api.applyBatch.mockRejectedValue(new Error('refusé'));
    const before = sharedState.currentReadings.map((reading) => ({ ...reading }));
    await expect(methods.applyRangeOperations(plan())).rejects.toThrow('refusé');
    expect(sharedState.currentReadings).toEqual(before);
  });

  it('refuse un relevé qui n\'est pas encore persisté', async () => {
    await expect(methods.applyRangeOperations([{ type: 'delete', readingId: 'tmp:inconnu' }]))
      .rejects.toThrow(RangeError);
    expect(api.applyBatch).not.toHaveBeenCalled();
  });
});
