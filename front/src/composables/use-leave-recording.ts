/**
 * Quitter la chronique ouverte pendant un enregistrement : demande d'abord,
 * puis termine la séance comme le bouton « Terminer » (relevé de fin et
 * correction automatique) et enregistre ses relevés.
 */
import { useI18n } from 'vue-i18n';
import { useObservation } from 'src/composables/use-observation';
import { confirmDialog } from 'src/utils/dialog-promise';

export const useLeaveRecording = () => {
  const { t } = useI18n();
  const observation = useObservation();
  const { sharedState } = observation;

  /** Une séance est ouverte ici, en cours ou en pause. */
  const isRecording = () => sharedState.isPlaying || sharedState.startTime != null;

  /**
   * À appeler avant toute action qui ouvre ou ferme une chronique. Vrai si
   * elle peut continuer ; faux si l'utilisateur garde sa séance, ou si les
   * derniers relevés n'ont pas pu être enregistrés.
   */
  const leaveRecording = async (): Promise<boolean> => {
    if (!isRecording()) return true;
    const recorded = sharedState.currentObservation;
    const confirmed = await confirmDialog({
      class: 'actograph-dialog',
      title: t('observation.leaveRecordingTitle'),
      message: t('observation.leaveRecordingMessage', { name: recorded?.name ?? '' }),
      cancel: { label: t('dialogs.cancel'), flat: true, noCaps: true },
      ok: { label: t('observation.leaveRecordingConfirm'), color: 'accent', noCaps: true },
    });
    if (!confirmed) return false;
    // La séance a pu être terminée, ou la chronique changée, pendant la question.
    if (sharedState.currentObservation?.id !== recorded?.id) return false;
    try {
      if (isRecording()) {
        observation.timerMethods.stopTimer();
        observation.readings.methods.autoCorrectReadings(true);
      }
      await observation.readings.methods.settleReadings();
      return true;
    } catch (error) {
      // La synchronisation signale l'échec ; la chronique reste ouverte avec ses relevés.
      console.error('Failed to save the readings before leaving the chronicle:', error);
      return false;
    }
  };

  return { isRecording, leaveRecording };
};
