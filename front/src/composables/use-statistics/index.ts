/**
 * Statistics composable
 * Manages statistics data and calculations for observations
 */

import { reactive, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useObservation } from 'src/composables/use-observation';
import { statisticsService } from '@services/observations/statistics.service';
import { protocolService } from '@services/observations/protocol.service';
import {
  IGeneralStatistics,
  ICategoryStatistics,
  IConditionalStatistics,
  IConditionalStatisticsRequest,
} from '@services/observations/statistics.interface';
import {
  calculateGeneralStatistics,
  calculateCategoryStatistics,
  calculateConditionalStatistics,
  scopeReadingsForStatistics,
  ReadingTypeEnum,
  type IReading as ICoreReading,
  type IProtocolItem,
  TimeDisplayFormatEnum,
} from '@actograph/core';
import {
  mapConditionalStatisticsResult,
  shouldUseLocalConditionalStatistics,
} from './conditional-statistics.utils';
import { createStatisticsDurationFormatter } from './statistics-duration.utils';

/** Ventilation du tableau « par catégorie » de la vue globale. */
export type GeneralStatisticsBreakdown = 'category' | 'group';

const sharedState = reactive({
  generalStatistics: null as IGeneralStatistics | null,
  categoryStatistics: null as ICategoryStatistics | null,
  conditionalStatistics: null as IConditionalStatistics | null,
  loading: false,
  error: null as string | null,
  treatPausesAsSeparateState: true,
  lastCategoryId: null as string | null,
  lastConditionalRequest: null as IConditionalStatisticsRequest | null,
  generalBreakdown: 'category' as GeneralStatisticsBreakdown,
});

let statisticsObservationWatchRegistered = false;

const resetStatisticsCache = () => {
  sharedState.generalStatistics = null;
  sharedState.categoryStatistics = null;
  sharedState.conditionalStatistics = null;
  sharedState.error = null;
  sharedState.lastCategoryId = null;
  sharedState.lastConditionalRequest = null;
  sharedState.generalBreakdown = 'category';
};

function normalizeReadingsForStatistics(readings: ICoreReading[]): {
  normalizedReadings: ICoreReading[];
  observationStart: Date;
  observationEnd: Date;
} | null {
  const { scopedReadings, observationStart, observationEnd } =
    scopeReadingsForStatistics(readings);

  if (!observationStart || !observationEnd || scopedReadings.length === 0) {
    return null;
  }

  const startT = observationStart.getTime();
  const endT = observationEnd.getTime();
  const normalizedReadings = scopedReadings.map((r) => {
    if (r.type !== ReadingTypeEnum.DATA) {
      return r;
    }
    const t = r.dateTime.getTime();
    if (t < startT || t > endT) {
      return { ...r, dateTime: new Date(Math.max(startT, Math.min(endT, t))) };
    }
    return r;
  });

  return { normalizedReadings, observationStart, observationEnd };
}

function getLocalStatisticsInputs(observation: ReturnType<typeof useObservation>) {
  const readings = observation.readings.sharedState.currentReadings as ICoreReading[];
  const protocol = observation.protocol.sharedState.currentProtocol;
  if (!readings.length || !protocol) {
    return null;
  }

  const normalized = normalizeReadingsForStatistics(readings);
  if (!normalized) {
    return null;
  }

  const protocolItems = protocolService.parseProtocolItems(protocol) as IProtocolItem[];
  return { ...normalized, protocolItems };
}

/**
 * Statistics composable
 */
export const useStatistics = () => {
  const observation = useObservation();
  const { t } = useI18n();

  /** Durée observée de la chronique (bornes des statistiques), pour choisir le format des durées. */
  const observedDurationMs = computed(() => {
    const readings = (observation.readings.sharedState.currentReadings || []) as ICoreReading[];
    const { observationStart, observationEnd } = scopeReadingsForStatistics(readings);
    return observationStart && observationEnd
      ? observationEnd.getTime() - observationStart.getTime()
      : 0;
  });

  const durationFormatter = computed(() => createStatisticsDurationFormatter(observedDurationMs.value, {
    year: t('statisticsUi.durationUnitYear'),
    years: t('statisticsUi.durationUnitYears'),
    month: t('statisticsUi.durationUnitMonth'),
    day: t('statisticsUi.durationUnitDay'),
    lessThanOneDay: t('statisticsUi.durationLessThanOneDay'),
  }, observation.sharedState.currentObservation?.meta?.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly, {
    day: t('statisticsUi.durationUnitDay'),
    hour: t('statisticsUi.durationUnitHour'),
    minute: t('statisticsUi.durationUnitMinute'),
    second: t('statisticsUi.durationUnitSecond'),
  }));

  /** Formateur unique : tableaux, infobulles des diagrammes et exports. */
  const formatDuration = (ms: number): string => durationFormatter.value(ms);

  if (!statisticsObservationWatchRegistered) {
    statisticsObservationWatchRegistered = true;
    watch(
      () => observation.sharedState.currentObservation?.id,
      (observationId, previousObservationId) => {
        if (observationId !== previousObservationId) {
          resetStatisticsCache();
        }
      },
    );
  }

  const methods = {
    /**
     * Load general statistics
     */
    loadGeneralStatistics: async () => {
      const currentObservation = observation.sharedState.currentObservation;
      if (!currentObservation?.id) {
        throw new Error('No observation loaded');
      }

      try {
        sharedState.loading = true;
        sharedState.error = null;

        const includePauses = !sharedState.treatPausesAsSeparateState;
        if (includePauses) {
          const inputs = getLocalStatisticsInputs(observation);
          if (!inputs) {
            sharedState.generalStatistics = {
              totalDuration: 0,
              totalReadings: 0,
              pauseCount: 0,
              pauseDuration: 0,
              observationDuration: 0,
              categories: [],
            };
            return;
          }
          sharedState.generalStatistics = calculateGeneralStatistics(
            inputs.normalizedReadings,
            inputs.protocolItems,
            true,
            {
              categoryGroups: currentObservation.meta?.categoryGroups,
            },
          );
        } else {
          sharedState.generalStatistics =
            await statisticsService.getGeneralStatistics(currentObservation.id);
        }
      } catch (error) {
        sharedState.error =
          error instanceof Error ? error.message : 'Unknown error';
        throw error;
      } finally {
        sharedState.loading = false;
      }
    },

    /**
     * Load category statistics
     */
    loadCategoryStatistics: async (categoryId: string) => {
      const currentObservation = observation.sharedState.currentObservation;
      if (!currentObservation?.id) {
        throw new Error('No observation loaded');
      }

      try {
        sharedState.loading = true;
        sharedState.error = null;
        sharedState.lastCategoryId = categoryId;

        const includePauses = !sharedState.treatPausesAsSeparateState;
        if (includePauses) {
          const inputs = getLocalStatisticsInputs(observation);
          if (!inputs) {
            sharedState.categoryStatistics = null;
            return;
          }

          const category = inputs.protocolItems.find(
            (item) => item.id === categoryId,
          );
          if (!category) {
            throw new Error('Category not found');
          }

          sharedState.categoryStatistics = calculateCategoryStatistics(
            category,
            inputs.normalizedReadings,
            inputs.observationStart,
            inputs.observationEnd,
            true,
          );
        } else {
          sharedState.categoryStatistics =
            await statisticsService.getCategoryStatistics(
              currentObservation.id,
              categoryId,
            );
        }
      } catch (error) {
        sharedState.error =
          error instanceof Error ? error.message : 'Unknown error';
        throw error;
      } finally {
        sharedState.loading = false;
      }
    },

    /**
     * Load conditional statistics
     */
    loadConditionalStatistics: async (
      request: IConditionalStatisticsRequest,
    ) => {
      const currentObservation = observation.sharedState.currentObservation;
      if (!currentObservation?.id) {
        throw new Error('No observation loaded');
      }

      try {
        sharedState.loading = true;
        sharedState.error = null;
        sharedState.lastConditionalRequest = request;

        const includePauses = shouldUseLocalConditionalStatistics(
          sharedState.treatPausesAsSeparateState,
        );
        if (includePauses) {
          const inputs = getLocalStatisticsInputs(observation);
          if (!inputs) {
            sharedState.conditionalStatistics = null;
            return;
          }

          const result = calculateConditionalStatistics(
            inputs.normalizedReadings,
            inputs.protocolItems,
            request,
            true,
          );
          sharedState.conditionalStatistics = mapConditionalStatisticsResult(
            request,
            result,
          );
        } else {
          sharedState.conditionalStatistics =
            await statisticsService.getConditionalStatistics(
              currentObservation.id,
              request,
            );
        }
      } catch (error) {
        sharedState.error =
          error instanceof Error ? error.message : 'Unknown error';
        throw error;
      } finally {
        sharedState.loading = false;
      }
    },

    /**
     * Format duration helper
     */
    formatDuration,
  };

  const computedState = {
    /**
     * Check if statistics can be calculated (observation has readings)
     */
    canCalculateStatistics: computed(() => {
      const readings =
        observation.readings.sharedState.currentReadings || [];
      return readings.length > 0;
    }),
    /** Vrai quand la vue globale peut basculer « par groupe ». */
    hasCategoryGroups: computed(() =>
      (sharedState.generalStatistics?.groups?.length ?? 0) > 0),
    observedDurationMs,
  };

  return {
    methods,
    sharedState,
    computedState,
  };
};

