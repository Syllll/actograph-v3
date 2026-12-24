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
import { askDialog } from 'src/utils/dialog-promise';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import { applyObservationMetaPatch, bindObservationMeta } from './meta-patch';

export type AdjustConsentChoice = 'accept' | 'copy';

/** Une seule question à la fois, tous écrans confondus. */
const asking = ref(false);

/** Copies faites mais jamais ouvertes, par chronique d'origine : un nouvel essai les ouvre. */
const unopenedCopies = new Map<number, { id: number; name: string }>();

export function useAdjustConsent() {
  const { t } = useI18n();
  const observation = useObservation();
  bindObservationMeta(observation);

  const currentId = () => observation.sharedState.currentObservation?.id ?? null;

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

  /** Copie de la chronique ouverte, celle d'un essai précédent si elle existe. `null` si rien n'est créé. */
  const createCopy = async (id: number): Promise<{ id: number; name: string } | null> => {
    const existing = unopenedCopies.get(id);
    if (existing) return existing;
    try {
      // La copie est faite par l'API : elle doit avoir les dernières saisies.
      await observation.readings.methods.settleReadings();
      await observationGraphMetaPersistQueue.whenIdle(id);
      const current = observation.sharedState.currentObservation;
      if (current?.id !== id) return null;
      const copy = await exportService.saveAsObservation(
        current, t('graphTools.consent.copyName', { name: current.name }));
      unopenedCopies.set(id, { id: copy.id, name: copy.name });
      return copy;
    } catch (error) {
      console.error('Failed to copy the chronicle to adjust:', error);
      const response = (error as { response?: { data?: { code?: string } } } | null)?.response;
      // Quota atteint : déjà signalé par l'intercepteur web.
      if (response?.data?.code !== 'OBSERVATION_QUOTA_EXCEEDED') {
        Notify.create({ type: 'negative', message: t('graphTools.consent.copyFailed') });
      }
      return null;
    }
  };

  /** Fait une copie de la chronique `id` et l'ouvre. Vrai si elle est ouverte. */
  const openCopy = async (id: number): Promise<boolean> => {
    const copy = await createCopy(id);
    if (!copy) return false;
    // Autre chronique ouverte pendant la copie : elle reste à l'écran.
    if (currentId() === id) {
      try {
        await observation.methods.loadObservation(copy.id);
      } catch (error) {
        console.error('Failed to open the copy to adjust:', error);
        // Copie supprimée entre-temps : le prochain essai en fait une autre.
        if ((error as { response?: { status?: number } } | null)?.response?.status === 404) unopenedCopies.delete(id);
      }
    }
    if (currentId() !== copy.id) {
      Notify.create({ type: 'warning', message: t('graphTools.consent.copyNotOpened', { name: copy.name }) });
      return false;
    }
    unopenedCopies.delete(id);
    Notify.create({ type: 'positive', message: t('graphTools.consent.copyOpened'), caption: copy.name });
    return true;
  };

  /**
   * Pose la question et applique la réponse. Rend la chronique qui peut être
   * ajustée (la chronique ouverte ou sa copie), `null` si aucune ne le peut.
   */
  const request = async (): Promise<number | null> => {
    const id = currentId();
    if (asking.value || id === null) return null;
    asking.value = true;
    try {
      const choice = await askDialog<AdjustConsentChoice>({ component: AdjustConsentDialog });
      if (!choice || currentId() !== id) return null;
      if (choice === 'copy' && !(await openCopy(id))) return null;
      const adjusted = currentId();
      return (await accept()) ? adjusted : null;
    } finally {
      asking.value = false;
    }
  };

  return { request, asking };
}
