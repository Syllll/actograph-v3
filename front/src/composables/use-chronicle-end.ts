/**
 * Relevé Fin d'une chronique qui l'exige (`meta.endRequired`, saisie manuelle) :
 * sans lui, pas de statistiques, et le graphe s'arrête au dernier relevé.
 * La date est toujours choisie par la personne.
 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { isRequiredEndMissing, ReadingTypeEnum } from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { waitForPendingReadingSynchronization } from 'src/composables/use-observation/use-readings';
import { useWindowSync } from 'src/composables/use-window-sync';
import { isWeb } from 'src/platform/runtime';
import { askDialog } from 'src/utils/dialog-promise';
import { isObservationMutationBlocked } from '@utils/observation-mutation-guard';
import EditReadingDialog, { type EditReadingPayload } from 'src/pages/userspace/observation/_components/readings-side/EditReadingDialog.vue';

export const useChronicleEnd = () => {
  const { t } = useI18n();
  const observation = useObservation();
  const windowSync = useWindowSync();
  const savingEnd = ref(false);

  // Pendant l'enregistrement, l'API ne connaît pas encore la fin : rien n'est affiché avant.
  const endMissing = computed(() => savingEnd.value || isRequiredEndMissing(
    observation.sharedState.currentObservation?.meta,
    observation.readings.sharedState.currentReadings || [],
  ));

  const canAddEnd = computed(() => {
    const id = observation.sharedState.currentObservation?.id;
    return !!id && !observation.sharedState.readOnlyObservation && !isObservationMutationBlocked(id)
      && (!isWeb || windowSync.canEdit(id));
  });

  const addEnd = async (): Promise<void> => {
    const id = observation.sharedState.currentObservation?.id;
    const times = observation.readings.sharedState.currentReadings
      .map((reading) => new Date(reading.dateTime).getTime()).filter(Number.isFinite);
    if (!times.length || !canAddEnd.value) return;
    const last = times.reduce((max, time) => Math.max(max, time));
    const name = t('readings.defaultChronicleEnd');
    const end = await askDialog<EditReadingPayload>({
      component: EditReadingDialog,
      componentProps: {
        reading: { name, type: ReadingTypeEnum.STOP, dateTime: new Date(last + 1) },
        minDateTime: new Date(last),
      },
    });
    // La chronique a pu être fermée ou terminée ailleurs pendant la question.
    if (!end || observation.sharedState.currentObservation?.id !== id || !canAddEnd.value || !endMissing.value) return;
    savingEnd.value = true;
    try {
      observation.readings.methods.addReading({ name, type: ReadingTypeEnum.STOP, dateTime: end.dateTime });
      await observation.readings.methods.synchronizeReadings();
      await waitForPendingReadingSynchronization();
    } finally {
      savingEnd.value = false;
    }
  };

  return { endMissing, savingEnd, canAddEnd, addEnd };
};
