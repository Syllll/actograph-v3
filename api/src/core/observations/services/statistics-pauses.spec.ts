import 'reflect-metadata';
import { ProtocolItemTypeEnum, ReadingTypeEnum } from '@actograph/core';
import { StatisticsService } from './statistics.service';
import type { ObservationRepository } from '../repositories/obsavation.repository';
import type { ReadingRepository } from '../repositories/reading.repository';

/**
 * Chronique inventée de 10 minutes, une pause d'une minute pendant l'état A :
 * 10:00 START, 10:01 A, 10:03 pause, 10:04 reprise, 10:05 B, 10:10 STOP.
 */
const T0 = Date.parse('2024-01-01T10:00:00.000Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000);
const MIN = 60_000;

const items = [
  {
    id: 'c',
    name: 'Posture',
    type: ProtocolItemTypeEnum.Category,
    action: 'continuous',
    children: [
      { id: 'a', name: 'A', type: ProtocolItemTypeEnum.Observable },
      { id: 'b', name: 'B', type: ProtocolItemTypeEnum.Observable },
    ],
  },
];

const readings = [
  { type: ReadingTypeEnum.START, dateTime: at(0) },
  { type: ReadingTypeEnum.DATA, dateTime: at(1), name: 'A' },
  { type: ReadingTypeEnum.PAUSE_START, dateTime: at(3) },
  { type: ReadingTypeEnum.PAUSE_END, dateTime: at(4) },
  { type: ReadingTypeEnum.DATA, dateTime: at(5), name: 'B' },
  { type: ReadingTypeEnum.STOP, dateTime: at(10) },
];

function serviceFor(meta: unknown): StatisticsService {
  const observationRepository = {
    findOneFromId: jest.fn().mockResolvedValue({
      id: 1,
      meta,
      protocol: { items: JSON.stringify(items) },
      readings,
    }),
  } as unknown as ObservationRepository;
  return new StatisticsService(observationRepository, {} as ReadingRepository);
}

const wholeChronicle = {
  targetCategoryId: 'c',
  groupOperator: 'AND',
  conditionGroups: [],
} as never;

/** Durée de A, durée de référence et part de A dans les trois calculs. */
async function summary(service: StatisticsService, includePauses?: boolean) {
  const general = await service.getGeneralStatistics(1, includePauses);
  const category = await service.getCategoryStatistics(1, 'c', includePauses);
  const conditional = await service.getConditionalStatistics(
    1,
    wholeChronicle,
    includePauses,
  );
  return {
    generalBase: general.observationDuration,
    categoryBase: category.observationDuration,
    conditionalBase: conditional.targetCategory.observationDuration,
    filteredDuration: conditional.filteredDuration,
    a: category.observables[0].onDuration,
    aShare: Math.round(category.observables[0].onPercentage),
    aShareConditional: Math.round(
      conditional.targetCategory.observables[0].onPercentage,
    ),
    pauseDuration: general.pauseDuration,
  };
}

const COUNTED = {
  generalBase: 10 * MIN,
  categoryBase: 10 * MIN,
  conditionalBase: 10 * MIN,
  filteredDuration: 10 * MIN,
  a: 4 * MIN,
  aShare: 40,
  aShareConditional: 40,
  pauseDuration: 1 * MIN,
};
const EXCLUDED = {
  generalBase: 9 * MIN,
  categoryBase: 9 * MIN,
  conditionalBase: 9 * MIN,
  filteredDuration: 9 * MIN,
  a: 3 * MIN,
  aShare: 33,
  aShareConditional: 33,
  pauseDuration: 1 * MIN,
};

describe('StatisticsService : place des pauses', () => {
  it('compte les pauses par défaut, quand la chronique ne dit rien', async () => {
    expect(await summary(serviceFor(undefined))).toEqual(COUNTED);
    expect(await summary(serviceFor({}))).toEqual(COUNTED);
  });

  it('suit le réglage de la chronique quand la requête ne précise rien', async () => {
    expect(
      await summary(serviceFor({ pausesInStatistics: 'excluded' })),
    ).toEqual(EXCLUDED);
    expect(
      await summary(serviceFor({ pausesInStatistics: 'counted' })),
    ).toEqual(COUNTED);
  });

  it('le choix de la requête passe avant le réglage enregistré', async () => {
    expect(
      await summary(serviceFor({ pausesInStatistics: 'excluded' }), true),
    ).toEqual(COUNTED);
    expect(await summary(serviceFor(undefined), false)).toEqual(EXCLUDED);
  });
});
