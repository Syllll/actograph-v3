/**
 * Pointeur que l'utilisatrice emploie : celui de son dernier appui sur la
 * page. Un ordinateur peut avoir un écran tactile, un téléphone une souris.
 * Avant tout appui, le doigt sur un appareil mobile, la souris ailleurs.
 */
import { computed, ref } from 'vue';
import { useQuasar } from 'quasar';

/** Le stylet se comporte comme le doigt : appui maintenu pour prendre la main. */
type PointerKind = 'mouse' | 'touch';

const last = ref<PointerKind | null>(null);
let listening = false;

/** Écoute gardée pour toute la vie de la page : elle vaut pour tous les écrans. */
function listen(): void {
  if (listening) return;
  listening = true;
  window.addEventListener('pointerdown', (event) => {
    last.value = event.pointerType === 'mouse' ? 'mouse' : 'touch';
  }, { capture: true, passive: true });
}

export function usePointerKind() {
  const $q = useQuasar();
  listen();
  return computed<PointerKind>(() => last.value ?? ($q.platform.is.mobile ? 'touch' : 'mouse'));
}
