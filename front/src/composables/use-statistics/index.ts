/**
 * Statistics composable
 * Manages statistics data and calculations for observations
 */

import { reactive, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useObservation } from 'src/composables/use-observation';
import { statisticsService } from '@services/observations/statistics.service';
import { observationService } from '@services/observations/index.service';
import {
  IGeneralStatistics,
  ICategoryStatistics,
  IConditionalStatistics,
  IConditionalStatisticsRequest,
} from '@services/observations/statistics.interface';
import {
  arePausesCountedInStatistics,
  scopeReadingsForStatistics,
  ReadingTypeEnum,
  type IReading as ICoreReading,
  type PausesInStatistics,
  TimeDisplayFormatEnum,
} from '@actograph/core';
import { mergeMetaIfSameObservation, observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import { createStatisticsDurationFormatter } from './statistics-duration.utils';

/** Ventilation du tableau « par catégorie » de la vue globale. */
export type GeneralStatisticsBreakdown = 'category' | 'group';

const sharedState = reactive({
  generalStatistics: null as IGeneralStatistics | null,
  categoryStatistics: null as ICategoryStatistics | null,
  conditionalStatistics: null as IConditionalStatistics | null,
  loading: false,
  error: null as string | null,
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

  /**
   * Les statistiques comptent-elles le temps de pause ? Réglage de la
   * chronique (`meta.pausesInStatistics`), compté par défaut. Le même choix
   * vaut pour les tableaux, les diagrammes et l'export.
   */
  const pausesCounted = computed(() =>
    arePausesCountedInStatistics(observation.sharedState.currentObservation?.meta));

  /** La chronique contient au moins une pause : le réglage n'a d'effet que dans ce cas. */
  const hasPauses = computed(() =>
    ((observation.readings.sharedState.currentReadings || []) as ICoreReading[])
      .some((reading) => reading.type === ReadingTypeEnum.PAUSE_START));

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

        sharedState.generalStatistics = await statisticsService.getGeneralStatistics(
          currentObservation.id,
          pausesCounted.value,
        );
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

        sharedState.categoryStatistics = await statisticsService.getCategoryStatistics(
          currentObservation.id,
          categoryId,
          pausesCounted.value,
        );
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

        sharedState.conditionalStatistics = await statisticsService.getConditionalStatistics(
          currentObservation.id,
          request,
          pausesCounted.value,
        );
      } catch (error) {
        sharedState.error =
          error instanceof Error ? error.message : 'Unknown error';
        throw error;
      } finally {
        sharedState.loading = false;
      }
    },

    /**
     * Change la place des pauses dans les statistiques de la chronique,
     * l'enregistre dans sa `meta`, puis recalcule ce qui est affiché.
     */
    setPausesCounted: async (counted: boolean) => {
      const current = observation.sharedState.currentObservation;
      if (!current?.id || counted === pausesCounted.value) return;
      const pausesInStatistics: PausesInStatistics = counted ? 'counted' : 'excluded';
      // Ce qui est affiché maintenant, relevé avant tout changement d'état.
      const shownCategoryId = sharedState.categoryStatistics ? sharedState.lastCategoryId : null;
      const shownConditionalRequest = sharedState.conditionalStatistics ? sharedState.lastConditionalRequest : null;
      observation.sharedState.currentObservation = {
        ...current, meta: { ...(current.meta ?? {}), pausesInStatistics },
      } as typeof observation.sharedState.currentObservation;
      void observationGraphMetaPersistQueue.schedule(current.id, { pausesInStatistics }, async (id, patch) => {
        try {
          const updated = await observationService.update(Number(id), { meta: patch });
          if (observationGraphMetaPersistQueue.hasPending(id)) return;
          const merged = mergeMetaIfSameObservation(observation.sharedState.currentObservation, id, updated?.meta);
          if (merged) observation.sharedState.currentObservation = merged as typeof observation.sharedState.currentObservation;
        } catch (error) {
          console.error('Failed to persist the pauses setting:', error);
        }
      });
      // Le calcul reçoit le choix en paramètre : il n'attend pas l'enregistrement.
      await methods.loadGeneralStatistics();
      if (shownCategoryId) await methods.loadCategoryStatistics(shownCategoryId);
      if (shownConditionalRequest) await methods.loadConditionalStatistics(shownConditionalRequest);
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
    pausesCounted,
    hasPauses,
  };

  return {
    methods,
    sharedState,
    computedState,
  };
};

