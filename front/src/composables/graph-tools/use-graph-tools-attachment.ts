/**
 * Branche les outils du graphe sur le moteur du composant qui l'appelle :
 * outil courant, ajustements, annotations, tracé d'origine et raccourcis de
 * l'historique.
 * Débranché quand le moteur change et au démontage.
 */
import { onBeforeUnmount, watch } from 'vue';
import type { PixiApp } from '@actograph/graph';
import { closeAnnotationsPanel } from './use-annotations-panel';
import { useGraphAdjusting, type GraphAdjustingOptions } from './use-graph-adjusting';
import { useGraphAnnotations } from './use-graph-annotations';
import { useGraphTools } from './use-graph-tools';
import { useHistoryShortcuts } from './use-history-shortcuts';
import { useOriginalReadings } from './use-original-readings';

export function useGraphToolsAttachment(getReadyPixiApp: () => PixiApp | null, options: GraphAdjustingOptions) {
  const adjusting = useGraphAdjusting(options);
  const attachable = [useGraphTools(), adjusting, useGraphAnnotations(), useOriginalReadings()];
  useHistoryShortcuts();

  let detach: Array<() => void> = [];
  const detachAll = () => {
    detach.forEach((stop) => stop());
    detach = [];
  };
  const stopWatching = watch(getReadyPixiApp, (pixiApp) => {
    detachAll();
    if (pixiApp) detach = attachable.map((part) => part.attach(pixiApp));
  }, { immediate: true });

  onBeforeUnmount(() => {
    stopWatching();
    detachAll();
    closeAnnotationsPanel();
  });

  return {
    /** Panneau d'un événement, à afficher par le composant (`EventPanelHost`). */
    eventPanel: adjusting.eventPanel,
  };
}
