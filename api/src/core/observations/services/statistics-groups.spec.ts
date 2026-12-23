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

  it('part du START, en saisie manuelle comme ailleurs', async () => {
    const statsFor = (startMinute: number) =>
      serviceFor({
        id: 1,
        meta: { entryMode: 'manual', endRequired: true },
        protocol: { items: JSON.stringify(items) },
        readings: [
          { type: ReadingTypeEnum.START, dateTime: at(startMinute) },
          { type: ReadingTypeEnum.DATA, dateTime: at(1), name: 'Cheffe' },
          { type: ReadingTypeEnum.DATA, dateTime: at(4), name: 'Fin · Poste' },
          { type: ReadingTypeEnum.STOP, dateTime: at(10) },
        ],
      }).getGeneralStatistics(1);
    // START resté après les états saisis : ils sont hors de la chronique.
    const late = await statsFor(9);
    expect(late.observationDuration).toBe(1 * MIN);
    expect(late.categories[0].totalDuration).toBe(0);
    // START reculé au premier relevé : ils comptent.
    const moved = await statsFor(1);
    expect(moved.observationDuration).toBe(9 * MIN);
    expect(moved.categories[0].totalDuration).toBe(3 * MIN);
  });

  it("s'arrête au dernier relevé sans relevé Fin, jamais à maintenant", async () => {
    const stats = await serviceFor({
      id: 1,
      mode: 'calendar',
      meta: { entryMode: 'manual' },
      protocol: { items: JSON.stringify(items) },
      readings: readings.slice(0, -1),
    }).getGeneralStatistics(1);
    expect(stats.totalDuration).toBe(5 * MIN);
  });

  it("un STOP clôt l'état : la session suivante ne le reprend pas", async () => {
    // Session 1 : Ville de 1 à 3 ; session 2 (6 à 10) : Ville seulement à 8.
    const stats = await serviceFor({
      id: 1,
      meta: {},
      protocol: { items: JSON.stringify(items) },
      readings: [
        { type: ReadingTypeEnum.START, dateTime: at(0) },
        { type: ReadingTypeEnum.DATA, dateTime: at(1), name: 'Ville' },
        { type: ReadingTypeEnum.STOP, dateTime: at(3) },
        { type: ReadingTypeEnum.START, dateTime: at(6) },
        { type: ReadingTypeEnum.DATA, dateTime: at(8), name: 'Ville' },
        { type: ReadingTypeEnum.STOP, dateTime: at(10) },
      ],
    }).getGeneralStatistics(1);
    expect(stats.categories[1].totalDuration).toBe(4 * MIN);
    // Durée totale inchangée : du premier START au dernier STOP.
    expect(stats.totalDuration).toBe(10 * MIN);
  });

  it('la plage visible du graphe (meta.graphTimeRange) ne change pas les statistiques', async () => {
    const base = {
      id: 1,
      protocol: { items: JSON.stringify(items) },
      readings,
    };
    const full = await serviceFor({ ...base, meta: {} }).getGeneralStatistics(
      1,
    );
    const zoomed = await serviceFor({
      ...base,
      meta: {
        graphTimeRange: {
          start: at(2).toISOString(),
          end: at(3).toISOString(),
        },
      },
    }).getGeneralStatistics(1);
    expect(zoomed).toEqual(full);
  });
});
