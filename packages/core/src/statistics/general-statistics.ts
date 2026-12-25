import { ProtocolItemTypeEnum, ProtocolItemActionEnum } from '../enums';
import {
  IReading,
  IProtocolItem,
  IGeneralStatistics,
  ICategoryStatisticsSummary,
} from '../types';
import { calculatePausePeriods, calculateReferenceDuration, sumPeriodDurations } from './period-calculator';
import { calculateSessionGaps } from '../utils/reading-sessions';
import {
  calculateContinuousObservableDurations,
  calculateDiscreteObservableCount,
  splitCategoryObservables,
} from './category-statistics';
import { scopeReadingsForStatistics } from './reading-scope';
import { calculateCategoryGroupStatistics } from './group-statistics';

export interface IGeneralStatisticsOptions {
  /** `observation.meta.categoryGroups` : ordre des groupes. */
  categoryGroups?: unknown;
  /** Compter le temps entre les séances dans la durée de référence (défaut). */
  includeSessionGaps?: boolean;
}

/**
 * Calculate general statistics for an observation
 */
export function calculateGeneralStatistics(
  readings: IReading[],
  protocolItems: IProtocolItem[],
  includePauses = true,
  options: IGeneralStatisticsOptions = {},
): IGeneralStatistics {
  if (!readings || readings.length === 0) {
    return {
      totalDuration: 0,
      totalReadings: 0,
      pauseCount: 0,
      pauseDuration: 0,
      observationDuration: 0,
      categories: [],
    };
  }

  const { scopedReadings, observationStart, observationEnd } =
    scopeReadingsForStatistics(readings);

  if (!observationStart || !observationEnd || scopedReadings.length === 0) {
    return {
      totalDuration: 0,
      totalReadings: scopedReadings.length,
      pauseCount: 0,
      pauseDuration: 0,
      observationDuration: 0,
      categories: [],
    };
  }

  const totalDuration =
    observationEnd.getTime() - observationStart.getTime();

  const pausePeriods = calculatePausePeriods(scopedReadings);
  const pauseDuration = pausePeriods.reduce(
    (sum, period) => sum + (period.end.getTime() - period.start.getTime()),
    0,
  );
  const pauseCount = pausePeriods.length;
  const sessionGaps = calculateSessionGaps(scopedReadings);
  const observationDuration = calculateReferenceDuration(
    { start: observationStart, end: observationEnd },
    includePauses ? [] : pausePeriods,
    options.includeSessionGaps === false ? sessionGaps : [],
  );

  const categories = calculateCategorySummaries(
    protocolItems,
    scopedReadings,
    pausePeriods,
    observationEnd,
    includePauses,
  );

  const groups = calculateCategoryGroupStatistics(protocolItems, scopedReadings, {
    pausePeriods,
    observationEnd,
    observationDuration,
    includePauses,
    categoryGroups: options.categoryGroups,
  });

  return {
    totalDuration,
    totalReadings: scopedReadings.length,
    pauseCount,
    pauseDuration,
    observationDuration,
    ...(sessionGaps.length > 0 ? { sessionGapDuration: sumPeriodDurations(sessionGaps) } : {}),
    categories,
    ...(groups.length > 0 ? { groups } : {}),
  };
}

/**
 * Calculate category summaries for general statistics
 */
export function calculateCategorySummaries(
  protocolItems: IProtocolItem[],
  readings: IReading[],
  pausePeriods: Array<{ start: Date; end: Date }>,
  observationEnd: Date,
  includePauses = false,
): ICategoryStatisticsSummary[] {
  const categories = protocolItems.filter(
    (item) => item.type === ProtocolItemTypeEnum.Category,
  );

  if (!categories.length) {
    return [];
  }

  return categories.map((category) => {
    const { stateObservables: observables, terminatorNames, stateEndName } = splitCategoryObservables(category);
    let totalCategoryDuration = 0;
    let activeObservablesCount = 0;

    // Check if category is continuous (only continuous categories have duration)
    const isContinuous = !category.action || category.action === ProtocolItemActionEnum.Continuous;

    for (const observable of observables) {
      if (isContinuous) {
        // For continuous categories: calculate duration
        const durations = calculateContinuousObservableDurations(
          observable.name || '',
          terminatorNames,
          readings,
          pausePeriods,
          observationEnd,
          includePauses,
          stateEndName,
        );

        if (durations.onDuration > 0) {
          totalCategoryDuration += durations.onDuration;
          activeObservablesCount++;
        }
      } else {
        // For discrete categories: only count occurrences
        const count = calculateDiscreteObservableCount(
          observable.name || '',
          readings,
        );

        if (count > 0) {
          activeObservablesCount++;
        }
      }
    }

    return {
      categoryId: category.id,
      categoryName: category.name || '',
      activeObservablesCount,
      totalDuration: totalCategoryDuration,
    };
  });
}

