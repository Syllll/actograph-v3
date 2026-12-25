import { onScopeDispose, watch } from 'vue';
import { useLeaveRecording } from 'src/composables/use-leave-recording';

/**
 * Bureau : fermer la fenêtre ou quitter l'application pendant un enregistrement
 * pose la même question que quitter la chronique. Le processus principal ne
 * retient la fermeture que s'il sait qu'une séance est ouverte ici.
 */
export function useRecordingClose() {
  const api = window.api;
  if (!api) return;
  const { isRecording, leaveRecording } = useLeaveRecording();
  const tell = (recording: boolean) => { void api.invoke('recording-state', recording); };
  const reply = (value: 'asked' | 'confirmed' | 'cancelled') => api.invoke('recording-close-reply', value);

  watch(isRecording, tell, { immediate: true, flush: 'sync' });
  const unsubscribe = api.on('confirm-recording-close', async () => {
    void reply('asked');
    void reply(await leaveRecording() ? 'confirmed' : 'cancelled');
  });
  onScopeDispose(() => {
    unsubscribe();
    tell(false);
  });
}
