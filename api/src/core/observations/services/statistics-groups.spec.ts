import 'reflect-metadata';
import { ProtocolItemTypeEnum, ReadingTypeEnum } from '@actograph/core';
import { StatisticsService } from './statistics.service';
import type { ObservationRepository } from '../repositories/obsavation.repository';
import type { ReadingRepository } from '../repositories/reading.repository';

/** Chronique inventée de 10 minutes, deux groupes, une fin explicite. */
const T0 = Date.parse('2024-01-01T10:00:00.000Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000);
const MIN = 60_000;

function serviceFor(observation: unknown): StatisticsService {
  const observationRepository = {
    findOneFromId: jest.fn().mockResolvedValue(observation),
  } as unknown as ObservationRepository;
  return new StatisticsService(observationRepository, {} as ReadingRepository);
}

const items = [
  {
    id: 'a',
    name: 'Poste',
    type: ProtocolItemTypeEnum.Category,
    action: 'continuous',
    meta: { group: 'Emploi', explicitEnd: true },
    children: [
      { id: 'a1', name: 'Cheffe', type: ProtocolItemTypeEnum.Observable },
      {
        id: 'a2',
        name: 'Fin · Poste',
        type: ProtocolItemTypeEnum.Observable,
        meta: { role: 'stateEnd' },
      },
    ],
  },
  {
    id: 'b',
    name: 'Lieu',
    type: ProtocolItemTypeEnum.Category,
    action: 'continuous',
    meta: { group: 'Logement' },
    children: [
      { id: 'b1', name: 'Ville', type: ProtocolItemTypeEnum.Observable },
    ],
  },
];

const readings = [
  { type: ReadingTypeEnum.START, dateTime: at(0) },
  { type: ReadingTypeEnum.DATA, dateTime: at(1), name: 'Cheffe' },
  { type: ReadingTypeEnum.DATA, dateTime: at(4), name: 'Fin · Poste' },
  { type: ReadingTypeEnum.DATA, dateTime: at(5), name: 'Ville' },
  { type: ReadingTypeEnum.STOP, dateTime: at(10) },
];

describe('StatisticsService : groupes et fin explicite', () => {
  it("renvoie les groupes dans l'ordre de meta.categoryGroups, sans compter la fin", async () => {
    const service = serviceFor({
      id: 1,
      meta: {
        categoryGroups: [
          { name: 'Logement', showTitle: true },
          { name: 'Emploi', showTitle: true },
        ],
      },
      protocol: { items: JSON.stringify(items) },
      readings,
    });
    const stats = await service.getGeneralStatistics(1);
    expect(
      stats.categories.map((c) => [
        c.categoryName,
        c.activeObservablesCount,
        c.totalDuration,
      ]),
    ).toEqual([
      ['Poste', 1, 3 * MIN],
      ['Lieu', 1, 5 * MIN],
    ]);
    expect(
      stats.groups?.map((g) => [g.groupName, g.coveredDuration, g.onCount]),
    ).toEqual([
      ['Logement', 5 * MIN, 1],
      ['Emploi', 3 * MIN, 1],
    ]);
  });

  it("n'ajoute pas de groupes quand aucune catégorie n'en a", async () => {
    const service = serviceFor({
      id: 1,
      meta: null,
      protocol: {
        items: JSON.stringify(items.map((item) => ({ ...item, meta: {} }))),
      },
      readings,
    });
    const stats = await service.getGeneralStatistics(1);
    expect(stats).not.toHaveProperty('groups');
  });

  it("la statistique de catégorie n'affiche pas l'observable de fin", async () => {
    const service = serviceFor({
      id: 1,
      meta: null,
      protocol: { items: JSON.stringify(items) },
      readings,
    });
    const stats = await service.getCategoryStatistics(1, 'a');
    expect(
      stats.observables.map((o) => [o.observableName, o.onDuration]),
    ).toEqual([['Cheffe', 3 * MIN]]);
  });

  it('compte en saisie manuelle les états saisis avant le START', async () => {
    // START posé à la création (après les dates saisies), aucun STOP.
    const manualReadings = [
      { type: ReadingTypeEnum.DATA, dateTime: at(1), name: 'Cheffe' },
      { type: ReadingTypeEnum.DATA, dateTime: at(4), name: 'Fin · Poste' },
      { type: ReadingTypeEnum.START, dateTime: at(10) },
    ];
    const build = (meta: unknown) =>
      serviceFor({
        id: 1,
        meta,
        protocol: { items: JSON.stringify(items) },
        readings: manualReadings,
      });
    const classic = await build(null).getGeneralStatistics(1);
    expect(classic.observationDuration).toBe(0);
    // Chronique manuelle antérieure à l'option : bornes historiques.
    const legacyManual = await build({
      entryMode: 'manual',
    }).getGeneralStatistics(1);
    expect(legacyManual.observationDuration).toBe(0);
    const manual = await build({
      entryMode: 'manual',
      readingBounds: 'readings',
    }).getGeneralStatistics(1);
    expect(manual.observationDuration).toBe(9 * MIN);
    expect(
      manual.categories.map((c) => [c.categoryName, c.totalDuration]),
    ).toEqual([
      ['Poste', 3 * MIN],
      ['Lieu', 0],
    ]);
  });
});
