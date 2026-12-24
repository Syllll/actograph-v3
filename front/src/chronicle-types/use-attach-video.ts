/**
 * « Attacher une vidéo » à la chronique ouverte : c'est une conversion vers le
 * type vidéo, avec les règles et la requête de `convertTo`.
 */
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useObservation } from 'src/composables/use-observation';
import { discardVideoFile, useVideoFilePicker } from 'src/composables/use-video-file-picker';
import { conversionRefusalTextKey } from './conversion-texts';
import { useChronicleType } from './use-chronicle-type';

export const useAttachVideo = () => {
  const $q = useQuasar();
  const { t } = useI18n();
  const { sharedState } = useObservation();
  const { canConvert, planConversion, convertTo } = useChronicleType();
  const { pickVideoFile } = useVideoFilePicker();

  /** Faux dès que l'enregistrement a commencé, ou si la chronique n'est pas modifiable ici. */
  const canAttachVideo = computed(() => canConvert.value && !!planConversion('video')?.allowed);

  const notifyRefused = (plan: ReturnType<typeof planConversion>) => $q.notify({
    type: 'warning',
    message: t('observation.attachVideoBlocked'),
    caption: t(conversionRefusalTextKey(canConvert.value ? plan : null)),
  });

  /** `onBusy` encadre l'enregistrement, pas le choix du fichier. */
  const attachVideo = async (onBusy?: (busy: boolean) => void): Promise<void> => {
    if (!canAttachVideo.value) {
      notifyRefused(planConversion('video'));
      return;
    }
    const observationId = sharedState.currentObservation?.id;
    const videoPath = await pickVideoFile();
    if (!videoPath) return;
    try {
      // Une autre chronique a été ouverte pendant le choix.
      if (sharedState.currentObservation?.id !== observationId) return;
      onBusy?.(true);
      const result = await convertTo('video', { videoPath });
      if (result.status === 'refused') notifyRefused(result.plan);
      if (result.status === 'error') {
        $q.notify({
          type: 'negative',
          message: t('chronicleTypes.convert.error'),
          caption: result.error instanceof Error ? result.error.message : undefined,
        });
      }
    } finally {
      onBusy?.(false);
      discardVideoFile(videoPath);
    }
  };

  return { canAttachVideo, attachVideo };
};
