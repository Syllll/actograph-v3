/**
 * « Un éditeur est ouvert » : panneaux de plage et d'événement, éditeur
 * d'annotation, dialogues et menus du graphe. Tant que c'est vrai, les
 * raccourcis de l'historique ne font rien : l'action annulée serait cachée
 * derrière ce qui est en cours de saisie.
 */
import { getCurrentScope, onScopeDispose, watch } from 'vue';

const open = new Set<symbol>();

export const isEditorOpen = (): boolean => open.size > 0;

/** Déclare un éditeur ouvert ; rend la fonction à appeler à sa fermeture. */
export function holdEditorOpen(): () => void {
  const token = Symbol('editor');
  open.add(token);
  return () => { open.delete(token); };
}

/** Déclare un éditeur ouvert tant que `isOpen` est vrai et que le composant est monté. */
export function trackOpenEditor(isOpen: () => boolean): void {
  let release: (() => void) | null = null;
  const stop = () => {
    release?.();
    release = null;
  };
  watch(isOpen, (value) => {
    stop();
    if (value) release = holdEditorOpen();
  }, { immediate: true, flush: 'sync' });
  if (getCurrentScope()) onScopeDispose(stop);
}
