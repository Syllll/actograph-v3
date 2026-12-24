/**
 * Durée d'une plage de la chronique ouverte, écrite comme dans la vue Plages :
 * différence civile (années, mois, jours) dans le fuseau de la chronique quand
 * le format long s'applique, sinon heures, minutes et secondes.
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getLocalTimeZone,
  getObservationTimeZone,
  scopeReadingsForStatistics,
  TimeDisplayFormatEnum,
  type IReading as ICoreReading,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { createRangeDurationFormatter } from 'src/composables/use-statistics/statistics-duration.utils';

export function useRangeDuration() {
  const { t } = useI18n();
  const observation = useObservation();

  const formatRangeDuration = computed(() => {
    const meta = observation.sharedState.currentObservation?.meta;
    const { observationStart, observationEnd } = scopeReadingsForStatistics(
      observation.readings.sharedState.currentReadings as unknown as ICoreReading[]);
    return createRangeDurationFormatter({
      observedDurationMs: observationStart && observationEnd
        ? observationEnd.getTime() - observationStart.getTime() : 0,
      units: {
        year: t('statisticsUi.durationUnitYear'),
        years: t('statisticsUi.durationUnitYears'),
        month: t('statisticsUi.durationUnitMonth'),
        day: t('statisticsUi.durationUnitDay'),
        lessThanOneDay: t('statisticsUi.durationLessThanOneDay'),
      },
      shortUnits: {
        day: t('statisticsUi.durationUnitDay'),
        hour: t('statisticsUi.durationUnitHour'),
        minute: t('statisticsUi.durationUnitMinute'),
        second: t('statisticsUi.durationUnitSecond'),
      },
      dateOnly: meta?.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly,
      calendar: !observation.isChronometerMode.value,
      timeZone: getObservationTimeZone(meta) ?? getLocalTimeZone(),
    });
  });

  return { formatRangeDuration };
}
