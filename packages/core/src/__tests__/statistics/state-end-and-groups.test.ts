import {
  ConditionOperatorEnum,
  ObservableStateEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
} from '../../enums';
import { IProtocolItem, IReading } from '../../types';
import { calculateCategoryStatistics } from '../../statistics/category-statistics';
import { calculateGeneralStatistics } from '../../statistics/general-statistics';
import { calculateConditionalStatistics } from '../../statistics/conditional-statistics';
import { collectCategoryStatePeriods } from '../../statistics/group-statistics';

/** Données inventées : chronique de 10 minutes. */
const T0 = Date.parse('2024-01-01T10:00:00.000Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000);
const MIN = 60_000;

const observable = (name: string, meta?: Record<string, unknown>): IProtocolItem => ({
  id: `obs-${name}`,
  name,
  type: ProtocolItemTypeEnum.Observable,
  ...(meta ? { meta } : {}),
});

function category(
  id: string,
  children: IProtocolItem[],
  options: { group?: string; discrete?: boolean; explicitEnd?: boolean } = {},
): IProtocolItem {
  return {
    id,
    name: `Catégorie ${id}`,
    type: ProtocolItemTypeEnum.Category,
    action: options.discrete ? ProtocolItemActionEnum.Discrete : ProtocolItemActionEnum.Continuous,
    meta: {
      ...(options.group ? { group: options.group } : {}),
      ...(options.explicitEnd ? { explicitEnd: true } : {}),
    },
    children,
  };
}

const data = (minutes: number, name: string): IReading => ({
  type: ReadingTypeEnum.DATA,
  dateTime: at(minutes),
  name,
});

const bounds = (readings: IReading[]): IReading[] => [
  { type: ReadingTypeEnum.START, dateTime: at(0) },
  ...readings,
  { type: ReadingTypeEnum.STOP, dateTime: at(10) },
];

const END = 'Fin · Catégorie a';

describe('statistiques : fin explicite d\'un état', () => {
  const plain = category('a', [observable('A'), observable('B')]);
  const withEnd = category('a', [observable('A'), observable('B'), observable(END, { role: 'stateEnd' })], {
    explicitEnd: true,
  });

  it('sans relevé de fin : résultats identiques à une catégorie sans observable de fin', () => {
    const readings = bounds([data(1, 'A'), data(4, 'B')]);
    const reference = calculateCategoryStatistics(plain, readings, at(0), at(10));
    expect(calculateCategoryStatistics(withEnd, readings, at(0), at(10))).toEqual(reference);
    expect(calculateGeneralStatistics(readings, [withEnd])).toEqual(calculateGeneralStatistics(readings, [plain]));
  });

  it('non-régression : une catégorie ordinaire garde ses durées historiques', () => {
    const stats = calculateCategoryStatistics(plain, bounds([data(1, 'A'), data(4, 'B')]), at(0), at(10));
    expect(stats.observables.map((o) => [o.observableName, o.onDuration, o.onCount])).toEqual([
      ['A', 3 * MIN, 1],
      ['B', 6 * MIN, 1],
    ]);
    expect(stats.totalCategoryDuration).toBe(9 * MIN);
  });

  it('un relevé de fin termine l\'état et n\'est jamais compté comme un état', () => {
    const readings = bounds([data(0, 'A'), data(2, END), data(5, 'B')]);
    const stats = calculateCategoryStatistics(withEnd, readings, at(0), at(10));
    expect(stats.observables.map((o) => o.observableName)).toEqual(['A', 'B']);
    expect(stats.observables.map((o) => [o.onDuration, o.onCount, o.onPercentage])).toEqual([
      [2 * MIN, 1, 20],
      [5 * MIN, 1, 50],
    ]);
    // 3 minutes non couvertes : visibles via observationDuration, pas absorbées.
    expect(stats.totalCategoryDuration).toBe(7 * MIN);
    expect(stats.observationDuration).toBe(10 * MIN);
  });

  it('statistiques générales : la fin ne compte ni en durée ni en observables actifs', () => {
    const stats = calculateGeneralStatistics(bounds([data(0, 'A'), data(2, END), data(5, 'B')]), [withEnd]);
    expect(stats.categories).toEqual([
      { categoryId: 'a', categoryName: 'Catégorie a', activeObservablesCount: 2, totalDuration: 7 * MIN },
    ]);
  });

  it('statistiques conditionnelles : la fin borne la condition et n\'apparaît pas en cible', () => {
    const other = category('b', [observable('X')]);
    const readings = bounds([data(0, 'A'), data(2, END), data(5, 'B'), data(0, 'X')]);
    const result = calculateConditionalStatistics(readings, [withEnd, other], {
      conditionGroups: [{
        observables: [{ observableName: 'A', state: ObservableStateEnum.ON }],
        operator: ConditionOperatorEnum.AND,
      }],
      groupOperator: ConditionOperatorEnum.AND,
      targetCategoryId: 'b',
    });
    expect(result.filteredPeriods).toEqual([{ start: at(0), end: at(2) }]);
    expect(result.categoryStatistics.observables[0]?.onDuration).toBe(2 * MIN);

    const target = calculateConditionalStatistics(readings, [withEnd, other], {
      conditionGroups: [],
      groupOperator: ConditionOperatorEnum.AND,
      targetCategoryId: 'a',
    });
    expect(target.categoryStatistics.observables.map((o) => [o.observableName, o.onDuration])).toEqual([
      ['A', 2 * MIN],
      ['B', 5 * MIN],
    ]);
  });

  it('collectCategoryStatePeriods : état ouvert prolongé jusqu\'à la fin, fin seule ignorée', () => {
    const { periods, onCount } = collectCategoryStatePeriods(
      withEnd,
      bounds([data(1, END), data(3, 'A'), data(6, END), data(8, 'B')]),
      at(10),
    );
    expect(periods).toEqual([{ start: at(3), end: at(6) }, { start: at(8), end: at(10) }]);
    expect(onCount).toBe(2);
  });
});

describe('statistiques par groupe de catégories', () => {
  const protocol = (): IProtocolItem[] => [
    category('a', [observable('A1'), observable('A2')], { group: 'Emploi' }),
    category('b', [observable('B1')], { group: 'Emploi' }),
    category('c', [observable('C1')], { group: 'Logement' }),
    category('d', [observable('D1')]),
    category('e', [observable('E1')], { group: 'Emploi', discrete: true }),
  ];
  const readings = bounds([
    data(1, 'A1'), data(4, 'A2'), // a : 1 → 10
    data(2, 'B1'), // b : 2 → 10, recouvre a
    data(5, 'C1'),
    data(3, 'D1'),
    data(6, 'E1'), data(7, 'E1'),
    { type: ReadingTypeEnum.PAUSE_START, dateTime: at(8) },
    { type: ReadingTypeEnum.PAUSE_END, dateTime: at(9) },
  ]);

  it('absent quand aucune catégorie n\'a de groupe (résultat inchangé)', () => {
    const items = protocol().map((item) => ({ ...item, meta: {} }));
    const stats = calculateGeneralStatistics(readings, items);
    expect('groups' in stats).toBe(false);
  });

  it('durée couverte sans double compte, occurrences sommées, ordre des groupes', () => {
    const stats = calculateGeneralStatistics(readings, protocol(), false, {
      categoryGroups: [{ name: 'Logement', showTitle: true }, { name: 'Emploi', showTitle: false }],
    });
    expect(stats.observationDuration).toBe(9 * MIN);
    expect(stats.groups?.map((g) => [g.groupName, g.coveredDuration, g.onCount])).toEqual([
      ['Logement', 4 * MIN, 1],
      // Union de a (1→10) et b (2→10), moins la pause de 8 à 9 : 8 min, pas 15.
      ['Emploi', 8 * MIN, 2 + 1 + 2],
      [null, 6 * MIN, 1],
    ]);
    const emploi = stats.groups?.[1];
    expect(emploi?.coveredPercentage).toBeCloseTo((8 / 9) * 100);
    expect(emploi?.categories).toEqual([
      { categoryId: 'a', categoryName: 'Catégorie a', continuous: true, coveredDuration: 8 * MIN, onCount: 2 },
      { categoryId: 'b', categoryName: 'Catégorie b', continuous: true, coveredDuration: 7 * MIN, onCount: 1 },
      { categoryId: 'e', categoryName: 'Catégorie e', continuous: false, coveredDuration: 0, onCount: 2 },
    ]);
  });

  it('avec les pauses incluses, la durée couverte garde la pause', () => {
    const stats = calculateGeneralStatistics(readings, protocol(), true);
    expect(stats.groups?.find((g) => g.groupName === 'Emploi')?.coveredDuration).toBe(9 * MIN);
  });

  it('exclut la fin explicite des occurrences et de la durée du groupe', () => {
    const items: IProtocolItem[] = [
      category('a', [observable('A1'), observable(END, { role: 'stateEnd' })], { group: 'Emploi', explicitEnd: true }),
    ];
    const stats = calculateGeneralStatistics(bounds([data(1, 'A1'), data(3, END)]), items);
    expect(stats.groups).toEqual([{
      groupName: 'Emploi',
      coveredDuration: 2 * MIN,
      coveredPercentage: 20,
      onCount: 1,
      categories: [{ categoryId: 'a', categoryName: 'Catégorie a', continuous: true, coveredDuration: 2 * MIN, onCount: 1 }],
    }]);
  });
});
