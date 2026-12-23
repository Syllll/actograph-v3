/**
 * Relevé Fin d'une chronique qui l'exige (`meta.endRequired`, saisie manuelle) :
 * sans lui, pas de statistiques, et le graphe s'arrête au dernier relevé.
 * La date est toujours choisie par la personne.
 */
import { computed, ref } from 'vue';
import { useQuasar } from 'quasar';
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
  const $q = useQuasar();
  const observation = useObservation();
  const windowSync = useWindowSync();
  const savingEnd = ref(false);
  /** Chronique dont la fin est posée mais pas encore enregistrée. */
  const unsavedId = ref<number | null>(null);
  const isUnsaved = () => unsavedId.value !== null
    && unsavedId.value === observation.sharedState.currentObservation?.id;

  // Tant que l'API ne connaît pas la fin, ses chiffres seraient faux : rien n'est affiché.
  const endMissing = computed(() => isUnsaved() || isRequiredEndMissing(
    observation.sharedState.currentObservation?.meta,
    observation.readings.sharedState.currentReadings || [],
  ));

  const canAddEnd = computed(() => {
    const id = observation.sharedState.currentObservation?.id;
    return !!id && !observation.sharedState.readOnlyObservation && !isObservationMutationBlocked(id)
      && (!isWeb || windowSync.canEdit(id));
  });

  /** Instant du dernier relevé (où le graphe s'arrête sans relevé Fin), `null` sans relevé. */
  const lastReadingTime = computed<Date | null>(() => {
    const times = (observation.readings.sharedState.currentReadings || [])
      .map((reading) => new Date(reading.dateTime).getTime()).filter(Number.isFinite);
    return times.length ? new Date(times.reduce((max, time) => Math.max(max, time))) : null;
  });

  /** Fin posable à l'instant présent : axe en dates (pas de chronomètre), dernier relevé passé. */
  const canEndNow = computed(() => canAddEnd.value && !isUnsaved() && !observation.isChronometerMode.value
    && !!lastReadingTime.value && lastReadingTime.value.getTime() < Date.now());

  /** Pose la fin à l'instant présent, sans question, et l'enregistre. */
  const endNow = async (): Promise<void> => {
    if (savingEnd.value || !canEndNow.value) return;
    const id = observation.sharedState.currentObservation?.id;
    if (!id) return;
    observation.readings.methods.addReading({ name: t('readings.defaultChronicleEnd'), type: ReadingTypeEnum.STOP, dateTime: new Date() });
    unsavedId.value = id;
    await addEnd();
  };

  /** Demande la date, ajoute la fin et l'enregistre ; après un échec, réessaie sans redemander. */
  const addEnd = async (): Promise<void> => {
    if (savingEnd.value || !canAddEnd.value) return;
    if (!isUnsaved() && !await askAndAddEnd()) return;
    savingEnd.value = true;
    try {
      await observation.readings.methods.synchronizeReadings();
      await waitForPendingReadingSynchronization();
      unsavedId.value = null;
    } catch (error) {
      console.error('Failed to save the end reading:', error);
      $q.notify({ type: 'negative', message: t('statisticsUi.addEndFailed') });
    } finally {
      savingEnd.value = false;
    }
  };

  const askAndAddEnd = async (): Promise<boolean> => {
    const id = observation.sharedState.currentObservation?.id;
    const times = observation.readings.sharedState.currentReadings
      .map((reading) => new Date(reading.dateTime).getTime()).filter(Number.isFinite);
    if (!id || !times.length) return false;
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
    if (!end || observation.sharedState.currentObservation?.id !== id || !canAddEnd.value || !endMissing.value) return false;
    observation.readings.methods.addReading({ name, type: ReadingTypeEnum.STOP, dateTime: end.dateTime });
    unsavedId.value = id;
    return true;
  };

  return { endMissing, savingEnd, canAddEnd, addEnd, lastReadingTime, canEndNow, endNow };
};
