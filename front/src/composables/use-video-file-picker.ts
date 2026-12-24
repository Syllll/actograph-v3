/**
 * Choix d'un fichier vidéo local. Sur le web, un fichier choisi reste en
 * mémoire tant qu'il n'est pas joint à une chronique : l'appelant le rend avec
 * `discardVideoFile` s'il ne l'utilise pas (sans effet sur un fichier joint).
 */
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';

export const discardVideoFile = (path: string | null | undefined): void => {
  if (path) window.api?.discardMediaFile?.(path);
};

export const videoFileName = (path: string | null): string => path?.split(/[/\\]/).pop() || path || '';

export const useVideoFilePicker = () => {
  const $q = useQuasar();
  const { t } = useI18n();

  /** Chemin du fichier choisi ; `null` si rien n'est choisi (une erreur est notifiée). */
  const pickVideoFile = async (): Promise<string | null> => {
    if (!window.api?.showOpenDialog) {
      $q.notify({ type: 'negative', message: t('dialogs.createObservation.electronUnavailable') });
      return null;
    }
    try {
      const result = await window.api.showOpenDialog({
        purpose: 'video',
        filters: [
          { name: t('dialogs.createObservation.videoFiles'), extensions: ['mp4', 'webm', 'ogg', 'mov', 'avi'] },
          { name: t('dialogs.createObservation.allFiles'), extensions: ['*'] },
        ],
      });
      return result.canceled ? null : result.filePaths?.[0] ?? null;
    } catch (error) {
      $q.notify({
        type: 'negative',
        message: t('dialogs.createObservation.videoSelectError'),
        caption: error instanceof Error ? error.message : undefined,
      });
      return null;
    }
  };

  return { pickVideoFile };
};
