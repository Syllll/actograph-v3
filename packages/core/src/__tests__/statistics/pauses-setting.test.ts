import {
  ConditionOperatorEnum,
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
