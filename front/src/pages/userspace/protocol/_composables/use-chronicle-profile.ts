import { computed } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import { getObservationProfile, isLiveRecordingInProgress, type IReading } from '@actograph/core';
import { protocolService, type ProtocolItem } from '@services/observations/protocol.service';
import { useObservation } from 'src/composables/use-observation';
import { waitForPendingReadingSynchronization } from 'src/composables/use-observation/use-readings';
import {
  mergeMetaIfSameObservation,
  observationGraphMetaPersistQueue,
} from 'src/utils/observation-meta-update';
import {
  buildStateEndChoiceRows,
  removeProfileMessageKey,
  type ApplyProfileDialogResult,
} from 'src/utils/apply-profile-plan';
import { askDialog, confirmDialog } from 'src/utils/dialog-promise';
import ApplyProfileDialog from '../_components/ApplyProfileDialog.vue';

/**
 * Modèle (profil) de la chronique courante : application explicite du
 * modèle Parcours à une chronique en mode calendrier (refusée pendant un
 * enregistrement en direct), et retrait du modèle, qui rétablit les réglages
 * sauvegardés à l'application (`meta.profilePrevious`).
 */
export const useChronicleProfile = () => {
  const { t } = useI18n();
  const observation = useObservation();

  const profile = computed(() =>
    getObservationProfile(observation.sharedState.currentObservation?.meta));
  const canApply = computed(() => {
    const current = observation.sharedState.currentObservation;
    return !!current?.id && current.mode !== 'chronometer' && profile.value === null;
  });
  /** Enregistrement en direct en cours : le modèle est proposé mais refusé. */
  const applyBlockedByRecording = computed(() =>
    isLiveRecordingInProgress(
      observation.sharedState.currentObservation?.meta,
      observation.readings.sharedState.currentReadings as unknown as IReading[],
    ));

  const applyParcours = async (): Promise<boolean> => {
    const current = observation.sharedState.currentObservation;
    const protocol = observation.protocol.sharedState.currentProtocol;
    if (!current?.id || !protocol?.id || !canApply.value) return false;
    if (applyBlockedByRecording.value) {
      Notify.create({ type: 'warning', message: t('profileUi.applyBlockedByRecording') });
      return false;
    }
    const rows = buildStateEndChoiceRows((protocol._items ?? []) as ProtocolItem[]);
    const request = await askDialog<ApplyProfileDialogResult>({
      component: ApplyProfileDialog,
      componentProps: { rows },
    });
    if (!request) return false;
    try {
      // Le lot renomme des relevés côté API : les écritures locales d'abord.
      await waitForPendingReadingSynchronization();
      await observationGraphMetaPersistQueue.whenIdle(current.id);
      const result = await protocolService.applyProfile({
        protocolId: protocol.id,
        profile: 'parcours',
        ...request,
      });
      const merged = mergeMetaIfSameObservation(observation.sharedState.currentObservation, current.id, result.meta);
      if (!merged) return true;
      observation.sharedState.currentObservation = merged as typeof observation.sharedState.currentObservation;
      await observation.protocol.methods.loadProtocol(merged as Parameters<typeof observation.protocol.methods.loadProtocol>[0]);
      await observation.readings.methods.loadReadings(
        merged as Parameters<typeof observation.readings.methods.loadReadings>[0],
        () => observation.sharedState.currentObservation?.id === current.id,
      );
      Notify.create({ type: 'positive', message: t('profileUi.applied') });
      return true;
    } catch (error) {
      console.error('Failed to apply the Parcours template:', error);
      const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
      Notify.create({ type: 'negative', message: t('profileUi.applyError'), caption: typeof message === 'string' ? message : undefined });
      return false;
    }
  };

  const removeProfile = async (): Promise<boolean> => {
    const current = observation.sharedState.currentObservation;
    const protocol = observation.protocol.sharedState.currentProtocol;
    if (!current?.id || !protocol?.id || profile.value === null) return false;
    // Dialogue simple : son « ok » n'a pas de valeur, d'où confirmDialog.
    const confirmed = await confirmDialog({
      title: t('profileUi.removeTitle'),
      message: t(removeProfileMessageKey(current.meta)),
      cancel: { label: t('dialogs.cancel'), flat: true, noCaps: true },
      ok: { label: t('profileUi.removeConfirm'), color: 'primary', noCaps: true },
    });
    if (!confirmed) return false;
    try {
      // La meta est réécrite côté API : les réglages locaux en attente d'abord.
      await observationGraphMetaPersistQueue.whenIdle(current.id);
      const result = await protocolService.removeProfile({ protocolId: protocol.id });
      const merged = mergeMetaIfSameObservation(observation.sharedState.currentObservation, current.id, result.meta);
      if (merged) observation.sharedState.currentObservation = merged as typeof observation.sharedState.currentObservation;
      return true;
    } catch (error) {
      console.error('Failed to remove the template:', error);
      Notify.create({ type: 'negative', message: t('profileUi.removeError') });
      return false;
    }
  };

  return { profile, canApply, applyBlockedByRecording, applyParcours, removeProfile };
};
