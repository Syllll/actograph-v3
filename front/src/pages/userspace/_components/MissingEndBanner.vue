<template>
  <q-banner v-if="visible" dense rounded inline-actions role="status">
    <template #avatar><q-icon name="warning" color="warning" /></template>
    {{ stopsAt ? t('statisticsUi.graphStopsAt', { date: stopsAt }) : t('statisticsUi.graphStopsAtLastReading') }}
    <template v-if="canAddEnd" #action>
      <q-btn v-if="canEndNow" flat dense no-caps color="accent" :disable="savingEnd"
        :label="t('statisticsUi.extendToToday')" data-test="end-today" @click="endNow" />
      <q-btn flat dense no-caps color="accent" :loading="savingEnd" :label="t('statisticsUi.addEnd')"
        data-test="add-end" @click="addEnd" />
    </template>
  </q-banner>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { getLocalTimeZone, getObservationTimeZone, ReadingTypeEnum, TimeDisplayFormatEnum } from '@actograph/core';
import { formatRangeTime } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';
import { useChronicleEnd } from 'src/composables/use-chronicle-end';
import { useObservation } from 'src/composables/use-observation';

/**
 * Page Graphe seulement : la vue mini d'une observation n'affiche aucun
 * avertissement. Dit où le graphe s'arrête (le dernier relevé) et, pour un
 * axe en dates, propose de poser la fin aujourd'hui en un clic.
 */
export default defineComponent({
  name: 'MissingEndBanner',
  setup() {
    const { t } = useI18n();
    const observation = useObservation();
    const { endMissing, savingEnd, canAddEnd, addEnd, lastReadingTime, canEndNow, endNow } = useChronicleEnd();
    // Une chronique encore vide n'a rien à terminer.
    const visible = computed(() => endMissing.value
      && observation.readings.sharedState.currentReadings.some((reading) => reading.type === ReadingTypeEnum.DATA));
    /** Date du dernier relevé, au format de l'axe (dates seules ou date et heure). */
    const stopsAt = computed(() => {
      const current = observation.sharedState.currentObservation;
      if (!lastReadingTime.value || observation.isChronometerMode.value) return '';
      return formatRangeTime(lastReadingTime.value, {
        kind: current?.meta?.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly ? 'date' : 'calendar',
        timeZone: getObservationTimeZone(current?.meta) ?? getLocalTimeZone(),
      });
    });
    return { t, visible, stopsAt, savingEnd, canAddEnd, addEnd, canEndNow, endNow };
  },
});
</script>
