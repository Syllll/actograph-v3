/**
 * Outils du graphe : Consulter, Ajuster, Annoter. Un seul état pour la page
 * Graphe et l'Atelier, remis à l'outil par défaut du type à chaque changement
 * de chronique.
 */
import { computed, effectScope, ref, watch } from 'vue';
import { resolveGraphEditingPolicy } from '@actograph/core';
import type { AnnotationToolKind, GraphToolId, PixiApp } from '@actograph/graph';
import { useObservation } from 'src/composables/use-observation';
import { usePlotEditingAvailability } from 'src/composables/use-plot-editing-availability';
import { useAdjustConsent } from './use-adjust-consent';

/** Outil choisi ; `null` : celui du type de la chronique. */
const chosen = ref<GraphToolId | null>(null);
const annotationKind = ref<AnnotationToolKind>('note');
/** Points trop rapprochés pour être ajustés sur le graphe monté. */
const disabledTargetCount = ref(0);

let watching = false;
function resetOnChronicleChange(observation: ReturnType<typeof useObservation>): void {
  if (watching) return;
  watching = true;
  effectScope(true).run(() => {
    watch(() => observation.sharedState.currentObservation?.id, () => {
      chosen.value = null;
      annotationKind.value = 'note';
    }, { flush: 'sync' });
  });
}

export function useGraphTools() {
  const observation = useObservation();
  const { block, enabled } = usePlotEditingAvailability();
  const consent = useAdjustConsent();
  resetOnChronicleChange(observation);

  /** Ajuster peut être choisi (au besoin, après l'avertissement). */
  const canAdjust = computed(() => block.value === null || block.value === 'consent');
  /** Annoter n'écrit pas dans les relevés : seule la lecture seule l'empêche. */
  const canAnnotate = computed(() =>
    !!observation.sharedState.currentObservation?.id && block.value !== 'locked');

  /** Outil en service : Consulter tant que l'outil choisi n'est pas disponible. */
  const tool = computed<GraphToolId>(() => {
    const wanted = chosen.value
      ?? resolveGraphEditingPolicy(observation.sharedState.currentObservation).defaultTool;
    if (wanted === 'adjust' && !enabled.value) return 'view';
    if (wanted === 'annotate' && !canAnnotate.value) return 'view';
    return wanted;
  });

  /** Choisit un outil ; Ajuster ouvre l'avertissement s'il n'est pas encore accepté. */
  const selectTool = async (next: GraphToolId): Promise<void> => {
    if (next === 'adjust') {
      if (!canAdjust.value) return;
      if (block.value === 'consent') {
        const accepted = await consent.request();
        // Une autre chronique a pu être ouverte depuis l'accord.
        if (accepted === null || observation.sharedState.currentObservation?.id !== accepted) return;
      }
    }
    if (next === 'annotate' && !canAnnotate.value) return;
    chosen.value = next;
  };

  /** Pousse l'outil et le sous-outil vers un moteur prêt ; rend le débranchement. */
  const attach = (pixiApp: PixiApp): (() => void) => {
    const scope = effectScope(true);
    scope.run(() => {
      watch([tool, annotationKind], ([current, kind]) => {
        pixiApp.setTool(current, { annotationKind: kind });
      }, { immediate: true });
    });
    return () => scope.stop();
  };

  return {
    tool,
    annotationKind,
    disabledTargetCount,
    availability: {
      /** Ce qui empêche d'ajuster (`usePlotEditingAvailability`). */
      block,
      /** Les relevés peuvent être écrits. */
      enabled,
      canAdjust,
      canAnnotate,
    },
    /** L'avertissement est affiché, ou la copie en cours. */
    asking: consent.asking,
    selectTool,
    attach,
  };
}
