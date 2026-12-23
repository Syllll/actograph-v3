import {
  buildCategoryPieChartData,
  buildCategoryPieChartColors,
  calculateUnaccountedPieDuration,
  filterAndSortPieChartObservables,
} from '../category-pie-chart.utils';
import { formatObservableOnPercentage, resolveTotalCategoryDuration } from '../statistics-export.utils';
import { IObservableStatistics } from '@services/observations/statistics.interface';

function mockObservable(
  id: string,
  name: string,
  onDuration: number,
  onPercentage: number,
  onCount: number,
): IObservableStatistics {
  return {
    observableId: id,
    observableName: name,
    onDuration,
    onPercentage,
    onCount,
  };
}

const MIN = 60 * 1000;

/** Fenêtre de 10 min dont 1 min de pause, pauses exclues : base de 9 min. */
const pausesExcluded = {
  observationDuration: 9 * MIN,
  totalCategoryDuration: 9 * MIN,
  pauseDuration: 1 * MIN,
  observables: [
    mockObservable('obs-a', 'obsA', 3 * MIN, (3 / 9) * 100, 1),
    mockObservable('obs-b', 'obsB', 6 * MIN, (6 / 9) * 100, 1),
  ],
};

/** La même fenêtre, pauses comptées : l'état en cours continue pendant la pause, base de 10 min. */
const pausesCounted = {
  observationDuration: 10 * MIN,
  totalCategoryDuration: 10 * MIN,
  pauseDuration: 1 * MIN,
  observables: [
    mockObservable('obs-a', 'obsA', 4 * MIN, 40, 1),
    mockObservable('obs-b', 'obsB', 6 * MIN, 60, 1),
  ],
};

const formatDuration = (ms: number) => `${ms}ms`;
const options = { unaccountedSegmentLabel: 'Unaccounted', formatDuration };

describe('buildCategoryPieChartData', () => {
  it.each([
    ['pauses comptées', pausesCounted],
    ['pauses exclues', pausesExcluded],
  ])('%s : pas de part « Pause », les parts font 100 %% et concordent avec les tableaux et l\'export', (_label, stats) => {
    const data = buildCategoryPieChartData(stats, options);

    expect(data.map((segment) => segment.label)).toEqual(['obsB', 'obsA']);
    expect(data.reduce((sum, segment) => sum + segment.value, 0)).toBeCloseTo(100, 5);
    // Même base que les pourcentages du tableau et de l'export.
    const base = resolveTotalCategoryDuration(stats);
    for (const segment of data) {
      const observable = stats.observables.find((obs) => obs.observableName === segment.label)!;
      expect(`${segment.value.toFixed(1)}%`).toBe(formatObservableOnPercentage(observable, base));
      expect(segment.durationLabel).toBe(`${observable.onDuration}ms`);
    }
  });

  it('pauses exclues : la part d\'un état est plus grande que pauses comptées, la pause ne dilue plus', () => {
    const excluded = buildCategoryPieChartData(pausesExcluded, options);
    const counted = buildCategoryPieChartData(pausesCounted, options);
    expect(excluded[0].value).toBeCloseTo((6 / 9) * 100, 5);
    expect(counted[0].value).toBeCloseTo(60, 5);
  });

  it('adds an unaccounted segment when the first observable starts after the observation START', () => {
    // Base de 9 min (10 min moins 1 min de pause exclue) ; le premier état
    // n'arrive qu'au bout d'une minute : ce temps n'appartient à aucun état.
    const statsWithLateFirstObservable = {
      observationDuration: 9 * MIN,
      pauseDuration: 1 * MIN,
      observables: [
        mockObservable('obs-a', 'obsA', 3 * MIN, (3 / 9) * 100, 1),
        mockObservable('obs-b', 'obsB', 5 * MIN, (5 / 9) * 100, 1),
      ],
    };

    const data = buildCategoryPieChartData(statsWithLateFirstObservable, options);

    expect(data).toHaveLength(3);
    expect(data[2].label).toBe('Unaccounted');
    expect(data[2].value).toBeCloseTo((1 / 9) * 100, 5);
    expect(data[2].durationLabel).toBe('60000ms');
    expect(data.reduce((sum, segment) => sum + segment.value, 0)).toBeCloseTo(100, 5);
  });

  it('does not add an unaccounted segment when observables fully cover the window', () => {
    const data = buildCategoryPieChartData(pausesExcluded, options);
    expect(data.some((segment) => segment.label === 'Unaccounted')).toBe(false);
  });

  it('mode avancé, pauses exclues : la base est la fenêtre filtrée sans son temps de pause', () => {
    const conditionalStats = {
      observationDuration: 1 * MIN,
      windowDuration: 2 * MIN,
      pauseDuration: 1 * MIN,
      observables: [mockObservable('obs-a', 'obsA', 1 * MIN, 100, 1)],
    };

    const data = buildCategoryPieChartData(conditionalStats, options);

    expect(data).toHaveLength(1);
    expect(data[0].value).toBeCloseTo(100, 5);
  });
});

describe('calculateUnaccountedPieDuration', () => {
  it('returns the gap between the reference duration and the accounted durations', () => {
    const stats = {
      observationDuration: 9 * MIN,
      pauseDuration: 1 * MIN,
      observables: [
        mockObservable('obs-a', 'obsA', 3 * MIN, 0, 1),
        mockObservable('obs-b', 'obsB', 5 * MIN, 0, 1),
      ],
    };

    expect(calculateUnaccountedPieDuration(stats)).toBe(1 * MIN);
  });

  it('returns 0 when there is no gap', () => {
    expect(calculateUnaccountedPieDuration(pausesExcluded)).toBe(0);
    expect(calculateUnaccountedPieDuration(pausesCounted)).toBe(0);
  });
});

describe('filterAndSortPieChartObservables', () => {
  it('drops observables with no duration and no count', () => {
    const observables = [
      mockObservable('obs-a', 'obsA', 0, 0, 0),
      mockObservable('obs-b', 'obsB', 60_000, 100, 1),
    ];

    expect(filterAndSortPieChartObservables(observables).map((o) => o.observableName)).toEqual([
      'obsB',
    ]);
  });

  it('sorts by descending duration', () => {
    const observables = [
      mockObservable('obs-a', 'obsA', 60_000, 0, 1),
      mockObservable('obs-b', 'obsB', 180_000, 0, 1),
      mockObservable('obs-c', 'obsC', 120_000, 0, 1),
    ];

    expect(filterAndSortPieChartObservables(observables).map((o) => o.observableName)).toEqual([
      'obsB',
      'obsC',
      'obsA',
    ]);
  });

  it('keeps the category declaration order for ties', () => {
    const observables = [
      mockObservable('obs-a', 'obsA', 60_000, 0, 1),
      mockObservable('obs-b', 'obsB', 60_000, 0, 1),
      mockObservable('obs-c', 'obsC', 120_000, 0, 1),
    ];

    expect(filterAndSortPieChartObservables(observables).map((o) => o.observableName)).toEqual([
      'obsC',
      'obsA',
      'obsB',
    ]);
  });
});

describe('buildCategoryPieChartColors', () => {
  it('appends the unaccounted color only when requested', () => {
    expect(buildCategoryPieChartColors()).toHaveLength(8);
    expect(buildCategoryPieChartColors(undefined, true)).toHaveLength(9);
    expect(buildCategoryPieChartColors(['#111111'], true)).toEqual(['#111111', '#D6D6D6']);
  });
});
