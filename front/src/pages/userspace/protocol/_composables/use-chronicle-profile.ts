import { computed } from 'vue';
import { Dialog, Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import { buildRemoveProfileMetaPatch, getObservationProfile } from '@actograph/core';
import { observationService } from '@services/observations/index.service';
import { protocolService, type ProtocolItem } from '@services/observations/protocol.service';
import { useObservation } from 'src/composables/use-observation';
import { waitForPendingReadingSynchronization } from 'src/composables/use-observation/use-readings';
import {
  mergeMetaIfSameObservation,
  observationGraphMetaPersistQueue,
} from 'src/utils/observation-meta-update';
import {
  buildStateEndChoiceRows,
  type ApplyProfileDialogResult,
} from 'src/utils/apply-profile-plan';
import ApplyProfileDialog from '../_components/ApplyProfileDialog.vue';

/** Ouvre un dialogue et attend `ok` (valeur) ou une fermeture (`null`). */
function ask<T>(options: Parameters<typeof Dialog.create>[0]): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: T | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    Dialog.create(options)
      .onOk((value: T) => settle(value))
      .onCancel(() => settle(null))
      .onDismiss(() => settle(null));
  });
}

/**
 * Modèle (profil) de la chronique courante : application explicite du
 * modèle Parcours à une chronique en mode calendrier, et retrait du modèle
 * (seul `profile` est remis à vide, les autres réglages restent).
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

  const applyParcours = async (): Promise<boolean> => {
    const current = observation.sharedState.currentObservation;
    const protocol = observation.protocol.sharedState.currentProtocol;
    if (!current?.id || !protocol?.id || !canApply.value) return false;
    const rows = buildStateEndChoiceRows((protocol._items ?? []) as ProtocolItem[]);
    const request = await ask<ApplyProfileDialogResult>({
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
    if (!current?.id || profile.value === null) return false;
    const confirmed = await ask<true>({
      title: t('profileUi.removeTitle'),
      message: t('profileUi.removeMessage'),
      cancel: { label: t('dialogs.cancel'), flat: true, noCaps: true },
      ok: { label: t('profileUi.removeConfirm'), color: 'primary', noCaps: true },
    });
    if (!confirmed) return false;
    const patch = buildRemoveProfileMetaPatch();
    observation.sharedState.currentObservation = {
      ...current, meta: { ...(current.meta ?? {}), ...patch },
    } as typeof observation.sharedState.currentObservation;
    await observationGraphMetaPersistQueue.schedule(current.id, patch, async (id, payload) => {
      try {
        const updated = await observationService.update(Number(id), { meta: payload });
        if (observationGraphMetaPersistQueue.hasPending(id)) return;
        const merged = mergeMetaIfSameObservation(observation.sharedState.currentObservation, id, updated?.meta);
        if (merged) observation.sharedState.currentObservation = merged as typeof observation.sharedState.currentObservation;
      } catch (error) {
        console.error('Failed to remove the template:', error);
        Notify.create({ type: 'negative', message: t('profileUi.removeError') });
      }
    });
    return true;
  };

  return { profile, canApply, applyParcours, removeProfile };
};
