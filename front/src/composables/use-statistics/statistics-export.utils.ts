import { IWorksheet } from '@lib-improba/utils/export.utils';
import {
  ICategoryStatistics,
  IConditionalStatistics,
  IGeneralStatistics,
  IObservableStatistics,
} from '@services/observations/statistics.interface';
import { describeConditions, sumTargetCategoryOccurrences } from './conditional-statistics.utils';
import { buildGroupStatisticsRows } from './group-statistics.utils';

export type StatisticsExportTab = 'general' | 'category' | 'advanced';
type TranslateFn = (key: string) => string;
type FormatDurationFn = (ms: number) => string;

/** Keep the warning inside every sheet, including single-sheet CSV exports. */
export const markProvisionalStatisticsWorksheets = (
  worksheets: IWorksheet[] | null,
  warning: string | null,
  t: TranslateFn,
): IWorksheet[] | null => {
  if (!worksheets || !warning) return worksheets;
  return worksheets.map((sheet) => ({
    ...sheet,
    columns: [...sheet.columns, { header: t('statisticsUi.colStatus'), key: 'observationStatus', width: 90 }],
    rows: (sheet.rows.length ? sheet.rows : [{}]).map((row) => ({ ...row, observationStatus: warning })),
  }));
};

export const buildStatisticsExportFileName = (observationName?: string | null): string => {
  const safeName = (
    (observationName || 'statistics').replace(/[<>:"/\\|?*]/g, '-').trim() || 'statistics'
  ).slice(0, 100);
  return `${safeName}-statistics`;
};

export const resolveTotalCategoryDuration = (
  category: Pick<
    ICategoryStatistics,
    'totalCategoryDuration' | 'observables' | 'observationDuration'
  >,
): number => {
  // Prefer the real observation window (first START to last STOP): it's the
  // only basis that accounts for time not covered by any observable (e.g. a
  // gap before the first observable of the category was recorded). Falling
  // back to the sum of on-durations silently absorbs that gap into the other
  // percentages instead of exposing it.
  if (category.observationDuration && category.observationDuration > 0) {
    return category.observationDuration;
  }

  let totalCategoryDuration = category.totalCategoryDuration || 0;
  if (totalCategoryDuration === 0) {
    totalCategoryDuration = category.observables.reduce(
      (sum, obs) => sum + (obs.onDuration || 0),
      0,
    );
  }
  return totalCategoryDuration;
};

export const formatObservableOnPercentage = (
  obs: Pick<IObservableStatistics, 'onDuration' | 'onPercentage'>,
  totalCategoryDuration: number,
): string => {
  let percentage = obs.onPercentage || 0;
  if (totalCategoryDuration > 0 && percentage === 0 && obs.onDuration > 0) {
    percentage = (obs.onDuration / totalCategoryDuration) * 100;
  }
  return `${percentage.toFixed(1)}%`;
};


/**
 * Lignes « Métrique / Valeur » de la vue globale, partagées par l'écran et
 * l'export. Sans aucune pause, les lignes de pauses n'apportent rien (la
 * durée sans pauses égale la durée totale) : elles sont omises. Avec des
 * pauses, la dernière ligne dit si elles sont comptées ou exclues : un export
 * lu seul reste interprétable. De même pour le temps entre les séances.
 */
export const buildGeneralMetricRows = (
  stats: IGeneralStatistics,
  t: TranslateFn,
  formatDuration: FormatDurationFn,
  pausesCounted = true,
  sessionGapsCounted = true,
): Array<{ label: string; value: string | number }> => {
  const hasPauses = stats.pauseCount > 0 || stats.pauseDuration > 0;
  return [
    { label: t('statisticsUi.metricTotalObservationDuration'), value: formatDuration(stats.totalDuration) },
    ...(hasPauses
      ? [{
          label: t('statisticsUi.metricObservationDurationExclPauses'),
          value: formatDuration(Math.max(0, stats.totalDuration - stats.pauseDuration)),
        }]
      : []),
    { label: t('statisticsUi.metricTotalReadings'), value: stats.totalReadings },
    ...(hasPauses
      ? [
          { label: t('statisticsUi.metricPauseCount'), value: stats.pauseCount },
          { label: t('statisticsUi.metricTotalPauseDuration'), value: formatDuration(stats.pauseDuration) },
          {
            label: t('statisticsUi.metricPausesHandling'),
            value: t(pausesCounted ? 'statisticsUi.pausesHandlingCounted' : 'statisticsUi.pausesHandlingExcluded'),
          },
        ]
      : []),
    ...(stats.sessionGapDuration
      ? [
          { label: t('statisticsUi.metricSessionGapDuration'), value: formatDuration(stats.sessionGapDuration) },
          {
            label: t('statisticsUi.metricSessionGapsHandling'),
            value: t(sessionGapsCounted ? 'statisticsUi.sessionGapsHandlingCounted' : 'statisticsUi.sessionGapsHandlingExcluded'),
          },
        ]
      : []),
  ];
};

/**
 * Dernières lignes des feuilles par catégorie : durée des pauses et du temps
 * entre les séances, et ce qu'ils deviennent.
 */
const buildSetAsideTimeRows = (
  category: Pick<ICategoryStatistics, 'pauseDuration' | 'sessionGapDuration'>,
  { pausesCounted, sessionGapsCounted }: { pausesCounted: boolean; sessionGapsCounted: boolean },
  t: TranslateFn,
  formatDuration: FormatDurationFn,
) => [
  {
    duration: category.pauseDuration || 0,
    label: pausesCounted ? 'statisticsUi.exportPausesCountedRow' : 'statisticsUi.exportPausesExcludedRow',
  },
  {
    duration: category.sessionGapDuration || 0,
    label: sessionGapsCounted ? 'statisticsUi.exportSessionGapsCountedRow' : 'statisticsUi.exportSessionGapsExcludedRow',
  },
]
  .filter(({ duration }) => duration > 0)
  .map(({ duration, label }) => ({
    observableName: t(label),
    onDuration: formatDuration(duration),
    onPercentage: '',
    onCount: '',
  }));

/** Durée d'une catégorie de la vue globale : « — » pour une catégorie ponctuelle, qui n'a pas de durée. */
export const formatCategorySummaryDuration = (
  category: { categoryId: string; totalDuration: number },
  formatDuration: FormatDurationFn,
  t: TranslateFn,
  categoryIsContinuous?: (categoryId: string) => boolean,
): string =>
  categoryIsContinuous && !categoryIsContinuous(category.categoryId)
    ? t('statisticsUi.noDuration')
    : formatDuration(category.totalDuration);

export interface BuildStatisticsWorksheetsInput {
  activeTab: StatisticsExportTab;
  generalStatistics: IGeneralStatistics | null;
  categoryStatistics: ICategoryStatistics | null;
  conditionalStatistics: IConditionalStatistics | null;
  /** Required for advanced tab export; defaults to continuous when omitted. */
  targetCategoryIsContinuous?: boolean;
  t: TranslateFn;
  formatDuration: FormatDurationFn;
  /** Vue globale : « par groupe » remplace la feuille par catégorie quand des groupes existent. */
  generalBreakdown?: 'category' | 'group';
  /** Vue globale : vrai pour une catégorie continue ; une ponctuelle n'a pas de durée (« — »). */
  categoryIsContinuous?: (categoryId: string) => boolean;
  /** Réglage de la chronique : les pauses sont comptées (défaut) ou exclues. */
  pausesCounted?: boolean;
  /** De même pour le temps entre les séances. */
  sessionGapsCounted?: boolean;
}

export const buildStatisticsWorksheets = (
  input: BuildStatisticsWorksheetsInput,
): IWorksheet[] | null => {
  const {
    activeTab,
    generalStatistics,
    categoryStatistics,
    conditionalStatistics,
    targetCategoryIsContinuous = true,
    t,
    formatDuration,
    generalBreakdown = 'category',
    categoryIsContinuous,
    pausesCounted = true,
    sessionGapsCounted = true,
  } = input;
  const setAsideTime = { pausesCounted, sessionGapsCounted };

  if (activeTab === 'general') {
    if (!generalStatistics) return null;

    const worksheets: IWorksheet[] = [
      {
        name: t('statisticsUi.exportSheetGeneral'),
        columns: [
          { header: t('statisticsUi.colMetric'), key: 'label', width: 40 },
          { header: t('statisticsUi.colValue'), key: 'value', width: 20 },
        ],
        rows: buildGeneralMetricRows(generalStatistics, t, formatDuration, pausesCounted, sessionGapsCounted),
      },
    ];

    const groups = generalStatistics.groups ?? [];
    if (generalBreakdown === 'group' && groups.length > 0) {
      const rows = buildGroupStatisticsRows(groups, {
        formatDuration,
        ungroupedLabel: t('statisticsUi.ungroupedLabel'),
      });
      let currentGroup = '';
      worksheets.push({
        name: t('statisticsUi.exportSheetGeneralByGroup'),
        columns: [
          { header: t('statisticsUi.colGroup'), key: 'groupName', width: 30 },
          { header: t('statisticsUi.colCategory'), key: 'categoryName', width: 30 },
          { header: t('statisticsUi.colCoveredDuration'), key: 'duration', width: 20 },
          { header: t('statisticsUi.colCoveredPercentage'), key: 'percentage', width: 20 },
          { header: t('statisticsUi.colOccurrences'), key: 'onCount', width: 15 },
        ],
        rows: rows.map((row) => {
          if (row.kind === 'group') currentGroup = row.name;
          return {
            groupName: currentGroup,
            categoryName: row.kind === 'category' ? row.name : '',
            duration: row.duration,
            percentage: row.percentage,
            onCount: row.onCount,
          };
        }),
      });
    } else if (generalStatistics.categories.length > 0) {
      worksheets.push({
        name: t('statisticsUi.exportSheetGeneralByCategory'),
        columns: [
          { header: t('statisticsUi.colCategory'), key: 'categoryName', width: 30 },
          { header: t('statisticsUi.colActiveObservables'), key: 'activeObservablesCount', width: 20 },
          { header: t('statisticsUi.colTotalDuration'), key: 'totalDuration', width: 20 },
        ],
        rows: generalStatistics.categories.map((cat) => ({
          categoryName: cat.categoryName,
          activeObservablesCount: cat.activeObservablesCount,
          totalDuration: formatCategorySummaryDuration(cat, formatDuration, t, categoryIsContinuous),
        })),
      });
    }

    return worksheets;
  }

  if (activeTab === 'category') {
    if (!categoryStatistics?.observables?.length) return null;

    const totalCategoryDuration = resolveTotalCategoryDuration(categoryStatistics);

    return [
      {
        name: `${t('statisticsUi.exportSheetCategory')} - ${categoryStatistics.categoryName}`,
        columns: [
          { header: t('statisticsUi.colObservable'), key: 'observableName', width: 30 },
          { header: t('statisticsUi.colOnDuration'), key: 'onDuration', width: 20 },
          { header: t('statisticsUi.colOnPercentage'), key: 'onPercentage', width: 20 },
          { header: t('statisticsUi.colOccurrences'), key: 'onCount', width: 15 },
        ],
        rows: [
          ...categoryStatistics.observables.map((obs) => ({
            observableName: obs.observableName,
            onDuration: formatDuration(obs.onDuration),
            onPercentage: formatObservableOnPercentage(obs, totalCategoryDuration),
            onCount: obs.onCount,
          })),
          ...buildSetAsideTimeRows(categoryStatistics, setAsideTime, t, formatDuration),
        ],
      },
    ];
  }

  if (activeTab === 'advanced') {
    if (!conditionalStatistics?.targetCategory) return null;

    const { targetCategory } = conditionalStatistics;
    const totalCategoryDuration = resolveTotalCategoryDuration(targetCategory);
    const observableRows = (targetCategory.observables || [])
      .filter((obs) => obs.onDuration > 0 || obs.onCount > 0)
      .map((obs) => ({
        observableName: obs.observableName,
        onDuration: formatDuration(obs.onDuration),
        onPercentage: formatObservableOnPercentage(obs, totalCategoryDuration),
        onCount: obs.onCount,
      }));

    const summaryRow = targetCategoryIsContinuous
      ? {
          observableName: `${t('statisticsUi.colFilteredDuration')} (${targetCategory.categoryName})`,
          onDuration: formatDuration(conditionalStatistics.filteredDuration),
          onPercentage: '',
          onCount: '',
        }
      : {
          observableName: `${t('statisticsUi.colFilteredOccurrences')} (${targetCategory.categoryName})`,
          onDuration: '',
          onPercentage: '',
          onCount: sumTargetCategoryOccurrences(targetCategory.observables),
        };
    // Un export lu seul doit dire sous quelles conditions il a été calculé.
    const conditions = describeConditions(conditionalStatistics.conditions, t);
    const conditionRows = conditions
      ? [{
          observableName: `${t('statisticsUi.exportConditionsRow')} ${conditions}`,
          onDuration: '',
          onPercentage: '',
          onCount: '',
        }]
      : [];

    return [
      {
        name: t('statisticsUi.exportSheetConditional'),
        columns: [
          { header: t('statisticsUi.colObservable'), key: 'observableName', width: 30 },
          { header: t('statisticsUi.colOnDuration'), key: 'onDuration', width: 20 },
          { header: t('statisticsUi.colOnPercentage'), key: 'onPercentage', width: 20 },
          { header: t('statisticsUi.colOccurrences'), key: 'onCount', width: 15 },
        ],
        rows: [
          ...conditionRows,
          summaryRow,
          ...observableRows,
          ...(targetCategoryIsContinuous ? buildSetAsideTimeRows(targetCategory, setAsideTime, t, formatDuration) : []),
        ],
      },
    ];
  }

  return null;
};
