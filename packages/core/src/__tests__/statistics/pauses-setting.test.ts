import {
  ConditionOperatorEnum,
  ObservableStateEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
} from '../../enums';
import type { IProtocolItem, IReading } from '../../types';
import { calculateCategoryStatistics } from '../../statistics/category-statistics';
import { calculateConditionalStatistics } from '../../statistics/conditional-statistics';
import { calculateGeneralStatistics } from '../../statistics/general-statistics';
import {
  arePausesCountedInStatistics,
  normalizePausesInStatistics,
} from '../../utils/observation-graph-meta';

/**
 * Chronique inventée de 10 minutes avec une pause d'une minute pendant
 * l'état A :
 * 10:00 START, 10:01 A, 10:03 pause, 10:04 reprise, 10:05 B, 10:10 STOP.
 */
const T0 = Date.parse('2024-01-01T10:00:00.000Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000);
const MIN = 60_000;

const category: IProtocolItem = {
  id: 'c',
  name: 'Posture',
  type: ProtocolItemTypeEnum.Category,
  action: ProtocolItemActionEnum.Continuous,
  children: [
    { id: 'a', name: 'A', type: ProtocolItemTypeEnum.Observable },
    { id: 'b', name: 'B', type: ProtocolItemTypeEnum.Observable },
  ],
} as IProtocolItem;

const readings: IReading[] = [
  { type: ReadingTypeEnum.START, dateTime: at(0) },
  { type: ReadingTypeEnum.DATA, dateTime: at(1), name: 'A' },
  { type: ReadingTypeEnum.PAUSE_START, dateTime: at(3) },
  { type: ReadingTypeEnum.PAUSE_END, dateTime: at(4) },
  { type: ReadingTypeEnum.DATA, dateTime: at(5), name: 'B' },
  { type: ReadingTypeEnum.STOP, dateTime: at(10) },
] as IReading[];

const wholeChronicle = {
  targetCategoryId: 'c',
  groupOperator: ConditionOperatorEnum.AND,
  conditionGroups: [],
};

describe('réglage de la chronique : meta.pausesInStatistics', () => {
  it('compte les pauses par défaut, les exclut seulement sur demande', () => {
    expect(normalizePausesInStatistics(undefined)).toBe('counted');
    expect(normalizePausesInStatistics('autre')).toBe('counted');
    expect(normalizePausesInStatistics('excluded')).toBe('excluded');
    expect(arePausesCountedInStatistics(undefined)).toBe(true);
    expect(arePausesCountedInStatistics({})).toBe(true);
    expect(arePausesCountedInStatistics({ pausesInStatistics: 'counted' })).toBe(true);
    expect(arePausesCountedInStatistics({ pausesInStatistics: 'excluded' })).toBe(false);
  });
});

describe.each([
  // Pauses comptées : A dure de 10:01 à 10:05, pause comprise ; base de 10 min.
  { label: 'pauses comptées', includePauses: true, base: 10 * MIN, a: 4 * MIN, b: 5 * MIN },
  // Pauses exclues : la minute de pause est retirée de A et de la base.
  { label: 'pauses exclues', includePauses: false, base: 9 * MIN, a: 3 * MIN, b: 5 * MIN },
])('$label : une seule base pour toutes les vues', ({ includePauses, base, a, b }) => {
  it('vue par catégorie', () => {
    const stats = calculateCategoryStatistics(category, readings, at(0), at(10), includePauses);
    expect(stats.observationDuration).toBe(base);
    expect(stats.pauseDuration).toBe(1 * MIN);
    expect(stats.observables.map((obs) => obs.onDuration)).toEqual([a, b]);
    expect(stats.observables[0].onPercentage).toBeCloseTo((a / base) * 100, 6);
    expect(stats.observables[1].onPercentage).toBeCloseTo((b / base) * 100, 6);
  });

  it('vue globale', () => {
    const stats = calculateGeneralStatistics(readings, [category], includePauses);
    expect(stats.totalDuration).toBe(10 * MIN);
    expect(stats.pauseCount).toBe(1);
    expect(stats.pauseDuration).toBe(1 * MIN);
    expect(stats.observationDuration).toBe(base);
    expect(stats.categories[0].totalDuration).toBe(a + b);
  });

  it('mode avancé sans condition : mêmes durées et mêmes pourcentages que la vue par catégorie', () => {
    const { categoryStatistics } = calculateConditionalStatistics(readings, [category], wholeChronicle, includePauses);
    const reference = calculateCategoryStatistics(category, readings, at(0), at(10), includePauses);
    expect(categoryStatistics.observationDuration).toBe(base);
    expect(categoryStatistics.observables.map((obs) => obs.onDuration)).toEqual([a, b]);
    categoryStatistics.observables.forEach((obs, index) => {
      expect(obs.onPercentage).toBeCloseTo(reference.observables[index].onPercentage, 6);
    });
  });
});

describe('mode avancé : les pauses se traitent comme dans les vues simples', () => {
  const events: IProtocolItem = {
    id: 'e',
    name: 'Événements',
    type: ProtocolItemTypeEnum.Category,
    action: ProtocolItemActionEnum.Discrete,
    children: [{ id: 'x', name: 'X', type: ProtocolItemTypeEnum.Observable }],
  } as IProtocolItem;
  const activity: IProtocolItem = {
    ...category,
    id: 'd',
    name: 'Activité',
    children: [{ id: 'z', name: 'Z', type: ProtocolItemTypeEnum.Observable }],
  } as IProtocolItem;
  const items = [category, events, activity];
  // Z et un événement X notés pendant la pause (10:03 à 10:04), A en cours ; X revient sous B.
  const withEvents: IReading[] = [
    ...readings.slice(0, 3),
    { type: ReadingTypeEnum.DATA, dateTime: at(3.25), name: 'Z' },
    { type: ReadingTypeEnum.DATA, dateTime: at(3.5), name: 'X' },
    ...readings.slice(3, 5),
    { type: ReadingTypeEnum.DATA, dateTime: at(6), name: 'X' },
    readings[5],
  ] as IReading[];

  const under = (state: ObservableStateEnum, targetCategoryId: string, includePauses: boolean) =>
    calculateConditionalStatistics(withEvents, items, {
      targetCategoryId,
      groupOperator: ConditionOperatorEnum.AND,
      conditionGroups: [{
        operator: ConditionOperatorEnum.AND,
        observables: [{ observableName: 'A', state }],
      }],
    }, includePauses).categoryStatistics;
  const { ON, OFF } = ObservableStateEnum;

  it.each([true, false])('occurrences identiques, pauses comptées ou non (%s)', (includePauses) => {
    expect(under(ON, 'e', includePauses).observables[0].onCount).toBe(1);
    expect(under(OFF, 'e', includePauses).observables[0].onCount).toBe(1);
    // A est en cours pendant la pause : il n'apparaît jamais sous « A off ».
    expect(under(ON, 'c', includePauses).observables.map((obs) => obs.onCount)).toEqual([1, 0]);
    expect(under(OFF, 'c', includePauses).observables.map((obs) => obs.onCount)).toEqual([0, 1]);
  });

  it('pauses exclues : seul le temps de pause est retiré, sous « on » comme sous « off »', () => {
    expect(under(ON, 'd', true)).toMatchObject({ observationDuration: 4 * MIN, pauseDuration: MIN });
    expect(under(ON, 'd', true).observables[0].onDuration).toBe(1.75 * MIN);
    expect(under(ON, 'd', false)).toMatchObject({ observationDuration: 3 * MIN, pauseDuration: MIN });
    expect(under(ON, 'd', false).observables[0].onDuration).toBe(1 * MIN);
    // « A off » ne contient aucune pause : le réglage n'y change rien.
    expect(under(OFF, 'd', true)).toMatchObject({ observationDuration: 6 * MIN, pauseDuration: 0 });
    expect(under(OFF, 'd', false)).toEqual(under(OFF, 'd', true));
  });
});
