/**
 * Ctrl/Cmd+Z annule, Ctrl/Cmd+Maj+Z et Ctrl+Y rétablissent la dernière action
 * faite sur le graphe, tant que le composant qui l'appelle est monté. Sans
 * effet dans un champ de saisie, qui a sa propre annulation, ni derrière un
 * dialogue ouvert.
 */
import { onBeforeUnmount, onMounted } from 'vue';
import { useGraphHistory } from './use-graph-history';

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

function isTyping(event: KeyboardEvent): boolean {
  const elements = [event.target, document.activeElement];
  return elements.some((element) => element instanceof Element && element.closest(EDITABLE) !== null);
}

const isDialogOpen = () => document.querySelector('.q-dialog__inner') !== null;

export function useHistoryShortcuts(): void {
  const history = useGraphHistory();

  const onKeydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    const undo = key === 'z' && !event.shiftKey;
    const redo = (key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey && !event.shiftKey);
    if (!(undo || redo) || isTyping(event) || isDialogOpen()) return;
    event.preventDefault();
    if (undo && history.canUndo.value) void history.undo();
    if (redo && history.canRedo.value) void history.redo();
  };

  onMounted(() => window.addEventListener('keydown', onKeydown));
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
}
