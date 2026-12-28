/**
 * Ctrl/Cmd+Z annule, Ctrl/Cmd+Maj+Z et Ctrl+Y rétablissent la dernière action
 * faite sur le graphe, tant que le composant qui l'appelle est monté. Sans
 * effet dans un champ de saisie, qui a sa propre annulation, ni tant qu'un
 * éditeur, un dialogue ou un menu est ouvert.
 */
import { onBeforeUnmount, onMounted } from 'vue';
import { isEditorOpen } from 'src/utils/open-editors';
import { useGraphHistory } from './use-graph-history';

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Dialogue d'une autre partie de l'app : la touche vient de l'intérieur. */
const DIALOG = '.q-dialog';
/** Sauf la liste des annotations : ses boutons agissent sur le graphe, à côté d'elle. */
const GRAPH_COMPANION = '[data-graph-companion]';

function isElsewhere(event: KeyboardEvent): boolean {
  const elements = [event.target, document.activeElement];
  return elements.some((element) => {
    if (!(element instanceof Element)) return false;
    if (element.closest(EDITABLE)) return true;
    const dialog = element.closest(DIALOG);
    return dialog !== null && dialog.querySelector(GRAPH_COMPANION) === null;
  });
}

export function useHistoryShortcuts(): void {
  const history = useGraphHistory();

  const onKeydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    const undo = key === 'z' && !event.shiftKey;
    const redo = (key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey && !event.shiftKey);
    if (!(undo || redo) || isEditorOpen() || isElsewhere(event)) return;
    event.preventDefault();
    if (undo && history.canUndo.value) void history.undo();
    if (redo && history.canRedo.value) void history.redo();
  };

  onMounted(() => window.addEventListener('keydown', onKeydown));
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
}
