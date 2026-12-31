/**
 * Statistics composable
 * Manages statistics data and calculations for observations
 */

import { reactive, computed, effectScope, watch } from 'vue';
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
  areSessionGapsCountedInStatistics,
  hasSessionGaps as readingsHaveSessionGaps,
  scopeReadingsForStatistics,
  ReadingTypeEnum,
  type IReading as ICoreReading,
  type PausesInStatistics,
  type SessionGapsInStatistics,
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

type StatisticsKind = 'generalStatistics' | 'categoryStatistics' | 'conditionalStatistics';
/** Dernière demande de chaque sorte : une réponse plus ancienne, arrivée en retard, est ignorée. */
const latestRequest: Record<StatisticsKind, number> = {
  generalStatistics: 0, categoryStatistics: 0, conditionalStatistics: 0,
};
let requestCount = 0;
let runningRequests = 0;

const resetStatisticsCache = () => {
  // Les calculs en cours portent sur la chronique précédente.
  for (const kind of Object.keys(latestRequest) as StatisticsKind[]) latestRequest[kind] = ++requestCount;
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

  /**
   * De même pour le temps entre la Fin d'une séance et le Début de la suivante
   * (`meta.sessionGapsInStatistics`), compté par défaut.
   */
  const sessionGapsCounted = computed(() =>
    areSessionGapsCountedInStatistics(observation.sharedState.currentObservation?.meta));

  const hasSessionGaps = computed(() =>
    readingsHaveSessionGaps((observation.readings.sharedState.currentReadings || []) as ICoreReading[]));

  /** Formateur unique : tableaux, infobulles des diagrammes et exports. */
  const formatDuration = (ms: number): string => durationFormatter.value(ms);

  if (!statisticsObservationWatchRegistered) {
    statisticsObservationWatchRegistered = true;
    // Hors du composant appelant : sinon la surveillance s'arrête en quittant la page.
    effectScope(true).run(() => watch(
      () => observation.sharedState.currentObservation?.id,
      resetStatisticsCache,
      // Tout de suite : un calcul demandé pour la nouvelle chronique vient après.
      { flush: 'sync' },
    ));
  }

  /**
   * Enregistre un réglage des statistiques dans la `meta` de la chronique, puis
   * recalcule ce qui est affiché.
   */
  const updateSettings = async (
    settings: { pausesInStatistics: PausesInStatistics } | { sessionGapsInStatistics: SessionGapsInStatistics },
  ): Promise<void> => {
    const current = observation.sharedState.currentObservation;
    if (!current?.id) return;
    // Ce qui est affiché maintenant, relevé avant tout changement d'état.
    const shownCategoryId = sharedState.categoryStatistics ? sharedState.lastCategoryId : null;
    const shownConditionalRequest = sharedState.conditionalStatistics ? sharedState.lastConditionalRequest : null;
    observation.sharedState.currentObservation = {
      ...current, meta: { ...(current.meta ?? {}), ...settings },
    } as typeof observation.sharedState.currentObservation;
    void observationGraphMetaPersistQueue.schedule(current.id, settings, async (id, patch) => {
      try {
        const updated = await observationService.update(Number(id), { meta: patch });
        if (observationGraphMetaPersistQueue.hasPending(id)) return;
        const merged = mergeMetaIfSameObservation(observation.sharedState.currentObservation, id, updated?.meta);
        if (merged) observation.sharedState.currentObservation = merged as typeof observation.sharedState.currentObservation;
      } catch (error) {
        console.error('Failed to persist the statistics settings:', error);
      }
    });
    // Le calcul reçoit le choix en paramètre : il n'attend pas l'enregistrement.
    await methods.loadGeneralStatistics();
    if (shownCategoryId) await methods.loadCategoryStatistics(shownCategoryId);
    if (shownConditionalRequest) await methods.loadConditionalStatistics(shownConditionalRequest);
  };

  /** Lance un calcul pour la chronique ouverte et garde sa réponse si rien ne l'a remplacé depuis. */
  const load = async <K extends StatisticsKind>(
    kind: K,
    request: (observationId: number) => Promise<(typeof sharedState)[K]>,
  ): Promise<void> => {
    const observationId = observation.sharedState.currentObservation?.id;
    if (!observationId) throw new Error('No observation loaded');
    const ticket = ++requestCount;
    latestRequest[kind] = ticket;
    runningRequests++;
    sharedState.loading = true;
    sharedState.error = null;
    try {
      const result = await request(observationId);
      if (latestRequest[kind] === ticket) sharedState[kind] = result;
    } catch (error) {
      if (latestRequest[kind] === ticket) {
        sharedState.error = error instanceof Error ? error.message : 'Unknown error';
      }
      throw error;
    } finally {
      sharedState.loading = --runningRequests > 0;
    }
  };

  const methods = {
    /**
     * Load general statistics
     */
    loadGeneralStatistics: () => load('generalStatistics', (id) =>
      statisticsService.getGeneralStatistics(id, pausesCounted.value, sessionGapsCounted.value)),

    /**
     * Load category statistics
     */
    loadCategoryStatistics: (categoryId: string) => load('categoryStatistics', (id) => {
      sharedState.lastCategoryId = categoryId;
      return statisticsService.getCategoryStatistics(
        id, categoryId, pausesCounted.value, sessionGapsCounted.value,
      );
    }),

    /**
     * Load conditional statistics
     */
    loadConditionalStatistics: (request: IConditionalStatisticsRequest) => load('conditionalStatistics', (id) => {
      sharedState.lastConditionalRequest = request;
      return statisticsService.getConditionalStatistics(
        id, request, pausesCounted.value, sessionGapsCounted.value,
      );
    }),

    /** Compte ou exclut les pauses, puis recalcule ce qui est affiché. */
    setPausesCounted: async (counted: boolean) => {
      if (counted === pausesCounted.value) return;
      await updateSettings({ pausesInStatistics: counted ? 'counted' : 'excluded' });
    },

    /** Compte ou exclut le temps entre les séances, puis recalcule ce qui est affiché. */
    setSessionGapsCounted: async (counted: boolean) => {
      if (counted === sessionGapsCounted.value) return;
      await updateSettings({ sessionGapsInStatistics: counted ? 'counted' : 'excluded' });
    },

    /**
     * Sous un diagramme : ce que deviennent les pauses et le temps entre les
     * séances, avec leur durée. Vide si la catégorie n'en a pas.
     */
    describeSetAsideTime: (
      category: Pick<ICategoryStatistics, 'pauseDuration' | 'sessionGapDuration'> | null | undefined,
    ): string[] => [
      ...(category?.pauseDuration
        ? [t(pausesCounted.value ? 'statisticsUi.pausesCountedCaption' : 'statisticsUi.pausesExcludedCaption',
          { duration: formatDuration(category.pauseDuration) })]
        : []),
      ...(category?.sessionGapDuration
        ? [t(sessionGapsCounted.value ? 'statisticsUi.sessionGapsCountedCaption' : 'statisticsUi.sessionGapsExcludedCaption',
          { duration: formatDuration(category.sessionGapDuration) })]
        : []),
    ],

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
    sessionGapsCounted,
    hasSessionGaps,
  };

  return {
    methods,
    sharedState,
    computedState,
  };
};

