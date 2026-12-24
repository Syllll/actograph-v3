/**
 * Avertissement à accepter avant le premier ajustement d'une chronique
 * enregistrée : ajuster l'original, ajuster une copie, ou ne rien changer.
 */
import { ref } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import { READINGS_ADJUSTMENT_META_KEY, writeAdjustmentConsent } from '@actograph/core';
import { exportService } from '@services/observations/export.service';
import AdjustConsentDialog from 'src/components/graph-tools/AdjustConsentDialog.vue';
import { useObservation } from 'src/composables/use-observation';
import { waitForPendingReadingSynchronization } from 'src/composables/use-observation/use-readings';
import { askDialog } from 'src/utils/dialog-promise';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import { applyObservationMetaPatch, bindObservationMeta } from './meta-patch';

export type AdjustConsentChoice = 'accept' | 'copy';

/** Une seule question à la fois, tous écrans confondus. */
const asking = ref(false);

export function useAdjustConsent() {
  const { t } = useI18n();
  const observation = useObservation();
  bindObservationMeta(observation);

  /** Enregistre l'acceptation sur la chronique ouverte. */
  const accept = async (): Promise<boolean> => {
    try {
      await applyObservationMetaPatch({ [READINGS_ADJUSTMENT_META_KEY]: writeAdjustmentConsent(new Date()) });
      return true;
    } catch (error) {
      console.error('Failed to save the adjustment consent:', error);
      Notify.create({ type: 'negative', message: t('graphTools.consent.saveFailed') });
      return false;
    }
  };

  /** Duplique la chronique ouverte et ouvre la copie. Vrai si la copie est ouverte. */
  const openCopy = async (): Promise<boolean> => {
    const current = observation.sharedState.currentObservation;
    if (!current?.id) return false;
    try {
      // La copie est faite par l'API : elle doit avoir les dernières saisies.
      await observation.readings.methods.synchronizeReadings();
      await waitForPendingReadingSynchronization();
      await observationGraphMetaPersistQueue.whenIdle(current.id);
      const copy = await exportService.saveAsObservation(
        current, t('graphTools.consent.copyName', { name: current.name }));
      await observation.methods.loadObservation(copy.id);
      if (observation.sharedState.currentObservation?.id !== copy.id) return false;
      Notify.create({ type: 'positive', message: t('graphTools.consent.copyOpened'), caption: copy.name });
      return true;
    } catch (error) {
      console.error('Failed to adjust a copy:', error);
      const response = (error as { response?: { data?: { code?: string } } } | null)?.response;
      // Quota atteint : déjà signalé par l'intercepteur web.
      if (response?.data?.code !== 'OBSERVATION_QUOTA_EXCEEDED') {
        Notify.create({ type: 'negative', message: t('graphTools.consent.copyFailed') });
      }
      return false;
    }
  };

  /** Pose la question et applique la réponse. Vrai si la chronique ouverte peut être ajustée. */
  const request = async (): Promise<boolean> => {
    if (asking.value) return false;
    asking.value = true;
    try {
      const id = observation.sharedState.currentObservation?.id;
      const choice = await askDialog<AdjustConsentChoice>({ component: AdjustConsentDialog });
      if (!choice || observation.sharedState.currentObservation?.id !== id) return false;
      if (choice === 'copy' && !(await openCopy())) return false;
      return await accept();
    } finally {
      asking.value = false;
    }
  };

  return { request, asking };
}
