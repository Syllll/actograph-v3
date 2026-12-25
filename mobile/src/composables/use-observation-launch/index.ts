import { useRouter } from 'vue-router';
import { useQuasar } from 'quasar';
import { useChronicle } from '../use-chronicle';

/**
 * Handles navigation to the observation screen, including the
 * continue vs. new-session flow when readings already exist.
 */
export function useObservationLaunch() {
  const router = useRouter();
  const $q = useQuasar();
  const chronicle = useChronicle();
  let isDuplicating = false;

  interface LaunchOptions {
    onChronicleListChanged?: () => void | Promise<void>;
  }

  const launchObservation = (options?: LaunchOptions) => {
    if (!chronicle.sharedState.currentChronicle) {
      return;
    }

    if (!chronicle.canRecord.value) {
      startNewObservation(options);
      return;
    }

    // Duplicating during an active session would leave the source session open.
    const isSessionActive = chronicle.sharedState.isPlaying || chronicle.sharedState.isPaused;
    if (!chronicle.hasReadings.value || isSessionActive) {
      router.push({ name: 'observation' });
      return;
    }

    $q.dialog({
      title: 'Observation en cours',
      message: 'Cette chronique contient déjà des relevés. Que souhaitez-vous faire ?',
      options: {
        type: 'radio',
        model: 'continue',
        items: [
          { label: 'Continuer à la suite des relevés existants', value: 'continue' },
          { label: 'Repartir sur une nouvelle observation', value: 'new' },
        ],
      },
      cancel: true,
      persistent: true,
      ok: {
        label: 'Valider',
        color: 'accent-strong',
      },
    }).onOk((choice: string) => {
      if (choice === 'continue') {
        router.push({ name: 'observation' });
        return;
      }

      if (choice === 'new') {
        startNewObservation(options);
      }
    });
  };

  /** Propose une nouvelle chronique vide avec le protocole de celle qui est ouverte. */
  const startNewObservation = (options?: LaunchOptions) => {
    const current = chronicle.sharedState.currentChronicle;
    if (!current) return;

    const sourceId = current.id;

    $q.dialog({
      title: 'Nouvelle observation',
      message:
        'Une nouvelle chronique sera créée avec le même protocole mais sans relevés. La chronique actuelle ne change pas.',
      cancel: true,
      persistent: true,
      ok: {
        label: 'Créer',
        color: 'accent-strong',
      },
    }).onOk(async () => {
      if (isDuplicating) return;

      isDuplicating = true;
      $q.loading.show({ message: 'Création de la nouvelle chronique...' });
      try {
        const created = await chronicle.methods.duplicateForNewSession(sourceId);
        await options?.onChronicleListChanged?.();
        $q.notify({
          type: 'positive',
          message: 'Nouvelle chronique créée',
          caption: created.name,
          position: 'top',
        });
        router.push({ name: 'observation' });
      } catch (error) {
        console.error('Failed to start new observation session:', error);
        $q.notify({
          type: 'negative',
          message: 'Erreur lors de la création de la nouvelle chronique',
          caption: error instanceof Error ? error.message : 'Erreur inconnue',
          position: 'top',
        });
      } finally {
        isDuplicating = false;
        $q.loading.hide();
      }
    });
  };

  return { launchObservation, startNewObservation };
}
