/**
 * Message d'un ajustement, avec « Annuler ». Il s'affiche dans le bandeau de
 * l'outil Ajuster quand ce bandeau est à l'écran : une notification couvrirait
 * la barre du graphe en haut, la réglette de temps en bas. Ailleurs (éditeurs
 * d'une plage ou d'un événement hors du graphe), c'est une notification.
 */
import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import { Notify, type QNotifyAction } from 'quasar';

const FEEDBACK_TIMEOUT_MS = 6000;

export interface AdjustFeedback {
  message: string;
  actionLabel: string;
  action: () => void;
}

/** Bandeaux affichés qui savent montrer le message. */
const hosts = ref(0);
const current = shallowRef<AdjustFeedback | null>(null);

/** Montre le message ; rend de quoi le fermer. */
export function showAdjustFeedback(feedback: AdjustFeedback): () => void {
  if (hosts.value === 0) {
    return Notify.create({
      message: feedback.message,
      color: 'grey-9',
      textColor: 'white',
      timeout: FEEDBACK_TIMEOUT_MS,
      position: 'top',
      attrs: { 'data-testid': 'graph-adjust-feedback' },
      actions: [{
        label: feedback.actionLabel,
        color: 'white',
        noCaps: true,
        'data-testid': 'graph-adjust-feedback-undo',
        handler: feedback.action,
      } as QNotifyAction],
    });
  }
  current.value = feedback;
  const dismiss = () => {
    clearTimeout(timer);
    if (current.value === feedback) current.value = null;
  };
  const timer = setTimeout(dismiss, FEEDBACK_TIMEOUT_MS);
  return dismiss;
}

/** À appeler dans le bandeau : `visible` dit s'il est à l'écran. */
export function useAdjustFeedbackHost(visible: Ref<boolean>): Readonly<Ref<AdjustFeedback | null>> {
  let counted = false;
  const count = (shown: boolean) => {
    if (shown === counted) return;
    counted = shown;
    hosts.value += shown ? 1 : -1;
    if (hosts.value === 0) current.value = null;
  };
  watch(visible, count, { immediate: true, flush: 'sync' });
  onBeforeUnmount(() => count(false));
  return current;
}
