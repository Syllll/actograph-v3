import {
  buildStatisticsExportFileName,
  buildStatisticsWorksheets,
  markProvisionalStatisticsWorksheets,
  formatObservableOnPercentage,
  resolveTotalCategoryDuration,
} from '../statistics-export.utils';

const t = (key: string) => key;
const formatDuration = (ms: number) => `${ms}ms`;

describe('buildStatisticsExportFileName', () => {
  it('sanitizes unsafe filesystem characters', () => {
    expect(buildStatisticsExportFileName('Test/Chronique:01')).toBe(
      'Test-Chronique-01-statistics',
    );
  });

  it('falls back when the observation name is empty', () => {
    expect(buildStatisticsExportFileName('   ')).toBe('statistics-statistics');
  });
});

describe('resolveTotalCategoryDuration', () => {
  it('uses the API total when provided', () => {
    expect(
      resolveTotalCategoryDuration({
        totalCategoryDuration: 500,
        observables: [{ onDuration: 100 } as any],
      }),
    ).toBe(500);
  });

  it('falls back to the sum of observable durations', () => {
    expect(
      resolveTotalCategoryDuration({
        totalCategoryDuration: 0,
        observables: [
          { onDuration: 250 } as any,
          { onDuration: 750 } as any,
        ],
      }),
    ).toBe(1000);
  });

  it('prefers observationDuration over the sum of observable durations, so an unattributed gap is not silently absorbed', () => {
    // First observable starts after the observation window's true start: the
    // sum of on-durations (1000) is less than the real window (1200).
    expect(
      resolveTotalCategoryDuration({
        totalCategoryDuration: 1000,
        observationDuration: 1200,
        observables: [
          { onDuration: 250 } as any,
          { onDuration: 750 } as any,
        ],
      }),
    ).toBe(1200);
  });
});

describe('formatObservableOnPercentage', () => {
  it('recalculates percentages when the API returns zero', () => {
    expect(
      formatObservableOnPercentage({ onDuration: 250, onPercentage: 0 }, 1000),
    ).toBe('25.0%');
  });

  it('keeps API percentages when present', () => {
    expect(
      formatObservableOnPercentage({ onDuration: 250, onPercentage: 33.3 }, 1000),
    ).toBe('33.3%');
  });
});

describe('buildStatisticsWorksheets', () => {
  const generalStatistics = {
    totalDuration: 1000,
    observationDuration: 900,
    totalReadings: 3,
    pauseCount: 1,
    pauseDuration: 100,
    categories: [
      {
        categoryId: 'cat-1',
        categoryName: 'Cat A',
        activeObservablesCount: 2,
        totalDuration: 400,
      },
    ],
  };

  it('builds general and per-category sheets', () => {
    const worksheets = buildStatisticsWorksheets({
      activeTab: 'general',
      generalStatistics,
      categoryStatistics: null,
      conditionalStatistics: null,
      t,
      formatDuration,
    });

    expect(worksheets).toHaveLength(2);
    expect(worksheets?.[0].name).toBe('statisticsUi.exportSheetGeneral');
    expect(worksheets?.[1].rows).toHaveLength(1);
  });

  it('returns null for category tab without observables', () => {
    expect(
      buildStatisticsWorksheets({
        activeTab: 'category',
        generalStatistics: null,
        categoryStatistics: {
          categoryId: 'cat-1',
          categoryName: 'Cat A',
          observables: [],
        },
        conditionalStatistics: null,
        t,
        formatDuration,
      }),
    ).toBeNull();
  });

  it('exports advanced stats with recalculated percentages', () => {
    const worksheets = buildStatisticsWorksheets({
      activeTab: 'advanced',
      generalStatistics: null,
      categoryStatistics: null,
      conditionalStatistics: {
        filteredDuration: 500,
        conditions: [],
        targetCategory: {
          categoryId: 'cat-1',
          categoryName: 'Cat A',
          totalCategoryDuration: 0,
          observables: [
            {
              observableId: 'obs-1',
              observableName: 'Obs 1',
              onDuration: 250,
              onPercentage: 0,
              onCount: 2,
            },
            {
              observableId: 'obs-2',
              observableName: 'Obs 2',
              onDuration: 0,
              onPercentage: 0,
              onCount: 0,
            },
          ],
        },
      },
      t,
      formatDuration,
    });

    expect(worksheets?.[0].rows).toHaveLength(2);
    expect(worksheets?.[0].rows?.[0].onDuration).toBe('500ms');
    expect(worksheets?.[0].rows?.[1].onPercentage).toBe('100.0%');
  });

  it('exports discrete advanced stats with filtered occurrence summary', () => {
    const worksheets = buildStatisticsWorksheets({
      activeTab: 'advanced',
      generalStatistics: null,
      categoryStatistics: null,
      conditionalStatistics: {
        filteredDuration: 500,
        conditions: [],
        targetCategory: {
          categoryId: 'cat-events',
          categoryName: 'Events',
          totalCategoryDuration: 0,
          observables: [
            {
              observableId: 'obs-1',
              observableName: 'Click',
              onDuration: 0,
              onPercentage: 0,
              onCount: 2,
            },
            {
              observableId: 'obs-2',
              observableName: 'Signal',
              onDuration: 0,
              onPercentage: 0,
              onCount: 1,
            },
          ],
        },
      },
      targetCategoryIsContinuous: false,
      t,
      formatDuration,
    });

    expect(worksheets?.[0].rows?.[0].observableName).toBe(
      'statisticsUi.colFilteredOccurrences (Events)',
    );
    expect(worksheets?.[0].rows?.[0].onDuration).toBe('');
    expect(worksheets?.[0].rows?.[0].onCount).toBe(3);
  });
});


describe('provisional statistics exports', () => {
  const sheet = { name: 'Stats', columns: [{ header: 'Count', key: 'count', width: 20 }], rows: [{ count: 2 }] };
  it('marks every Excel worksheet while keeping their data', () => {
    const sheets = markProvisionalStatisticsWorksheets([sheet, { ...sheet, name: 'Categories' }], 'Missing End', t)!;
    expect(sheets).toHaveLength(2);
    for (const result of sheets) {
      expect(result.columns[result.columns.length - 1]).toMatchObject({ key: 'observationStatus' });
      expect(result.rows[0]).toEqual({ count: 2, observationStatus: 'Missing End' });
    }
    expect(sheet.rows).toEqual([{ count: 2 }]);
    expect(sheet.columns).toHaveLength(1);
  });
  it('keeps a single-sheet export eligible for CSV and includes the warning', () => {
    const sheets = markProvisionalStatisticsWorksheets([sheet], 'Missing End', t)!;
    expect(sheets).toHaveLength(1);
    expect(sheets[0].rows[0].observationStatus).toBe('Missing End');
  });
  it('leaves completed exports unchanged', () => {
    const sheets = [sheet];
    expect(markProvisionalStatisticsWorksheets(sheets, null, t)).toBe(sheets);
  });
  it('returns no sheets when there are no results', () => {
    expect(markProvisionalStatisticsWorksheets(null, 'Missing End', t)).toBeNull();
  });
});

describe('export : place des pauses', () => {
  const MIN = 60_000;
  const observable = (name: string, onDuration: number, base: number) => ({
    observableId: name, observableName: name, onDuration, onPercentage: (onDuration / base) * 100, onCount: 1,
  });
  // Dix minutes dont une de pause pendant l'état A.
  const counted = {
    categoryId: 'c', categoryName: 'Posture', pauseDuration: MIN, observationDuration: 10 * MIN,
    observables: [observable('A', 4 * MIN, 10 * MIN), observable('B', 5 * MIN, 10 * MIN)],
  };
  const excluded = {
    categoryId: 'c', categoryName: 'Posture', pauseDuration: MIN, observationDuration: 9 * MIN,
    observables: [observable('A', 3 * MIN, 9 * MIN), observable('B', 5 * MIN, 9 * MIN)],
  };
  const categorySheet = (categoryStatistics: typeof counted, pausesCounted?: boolean) => buildStatisticsWorksheets({
    activeTab: 'category', generalStatistics: null, categoryStatistics, conditionalStatistics: null,
    t, formatDuration, pausesCounted,
  })![0].rows;

  it('pauses comptées (défaut) : pourcentages sur toute la durée, ligne de pause explicite', () => {
    expect(categorySheet(counted)).toEqual([
      { observableName: 'A', onDuration: `${4 * MIN}ms`, onPercentage: '40.0%', onCount: 1 },
      { observableName: 'B', onDuration: `${5 * MIN}ms`, onPercentage: '50.0%', onCount: 1 },
      { observableName: 'statisticsUi.exportPausesCountedRow', onDuration: `${MIN}ms`, onPercentage: '', onCount: '' },
    ]);
  });

  it('pauses exclues : durées et pourcentages sans le temps de pause', () => {
    expect(categorySheet(excluded, false)).toEqual([
      { observableName: 'A', onDuration: `${3 * MIN}ms`, onPercentage: '33.3%', onCount: 1 },
      { observableName: 'B', onDuration: `${5 * MIN}ms`, onPercentage: '55.6%', onCount: 1 },
      { observableName: 'statisticsUi.exportPausesExcludedRow', onDuration: `${MIN}ms`, onPercentage: '', onCount: '' },
    ]);
  });

  it('sans pause, aucune ligne de pause', () => {
    const rows = categorySheet({ ...counted, pauseDuration: 0 });
    expect(rows.map((row) => row.observableName)).toEqual(['A', 'B']);
  });

  it('dit aussi ce que devient le temps entre les séances', () => {
    const labels = (sessionGapsCounted?: boolean) => buildStatisticsWorksheets({
      activeTab: 'category', generalStatistics: null, conditionalStatistics: null,
      categoryStatistics: { ...counted, sessionGapDuration: 2 * MIN },
      t, formatDuration, sessionGapsCounted,
    })![0].rows.slice(3);
    const row = { onDuration: `${2 * MIN}ms`, onPercentage: '', onCount: '' };
    expect(labels()).toEqual([{ observableName: 'statisticsUi.exportSessionGapsCountedRow', ...row }]);
    expect(labels(false)).toEqual([{ observableName: 'statisticsUi.exportSessionGapsExcludedRow', ...row }]);
  });

  it('mode avancé : même ligne de pause, après les observables', () => {
    const rows = buildStatisticsWorksheets({
      activeTab: 'advanced', generalStatistics: null, categoryStatistics: null,
      conditionalStatistics: { conditions: [], targetCategory: excluded, filteredDuration: 10 * MIN } as never,
      t, formatDuration, pausesCounted: false,
    })![0].rows;
    expect(rows.at(-1)).toEqual({
      observableName: 'statisticsUi.exportPausesExcludedRow', onDuration: `${MIN}ms`, onPercentage: '', onCount: '',
    });
  });
});

describe('export du mode avancé', () => {
  const build = (conditions: unknown[]) => buildStatisticsWorksheets({
    activeTab: 'advanced',
    generalStatistics: null,
    categoryStatistics: null,
    conditionalStatistics: {
      conditions,
      targetCategory: { categoryId: 'p', categoryName: 'Posture', observables: [] },
      filteredDuration: 60,
    } as never,
    t,
    formatDuration,
  })?.[0].rows.map((row) => row.observableName);

  it('nomme les conditions du calcul en première ligne', () => {
    expect(build([{
      operator: 'or',
      observables: [{ observableName: 'Active', state: 'on' }, { observableName: 'Debout', state: 'off' }],
    }])?.[0]).toBe(
      'statisticsUi.exportConditionsRow Active statisticsUi.conditionIs statisticsUi.stateOn '
      + 'statisticsUi.operatorOr Debout statisticsUi.conditionIs statisticsUi.stateOff',
    );
  });

  it('n’ajoute rien sans condition', () => {
    expect(build([])).toEqual(['statisticsUi.colFilteredDuration (Posture)']);
  });
});
