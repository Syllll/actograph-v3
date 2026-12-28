/**
 * Liste des annotations : une seule à la fois, ouverte depuis le bandeau
 * d'Annoter ou le menu « Affichage », fermée en quittant le graphe ou la chronique.
 */
import { ref } from 'vue';
import { Dialog, type DialogChainObject } from 'quasar';
import AnnotationsPanel from '@components/graph-tools/AnnotationsPanel.vue';

const opened = ref(false);
let dialog: DialogChainObject | null = null;

export const annotationsPanelOpened = opened;

export function openAnnotationsPanel(): void {
  if (dialog) return;
  const current = Dialog.create({ component: AnnotationsPanel });
  dialog = current;
  opened.value = true;
  current.onDismiss(() => {
    if (dialog !== current) return;
    dialog = null;
    opened.value = false;
  });
}

export function closeAnnotationsPanel(): void {
  dialog?.hide();
}

export const toggleAnnotationsPanel = (): void => (dialog ? closeAnnotationsPanel() : openAnnotationsPanel());
