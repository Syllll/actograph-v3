/**
 * Édition des états depuis le graphe d'analyse (chroniques en saisie
 * manuelle, hors lecture seule). Un clic sur un état ouvre l'éditeur de plage
 * en modification, un clic sur une zone vide d'une ligne continue l'ouvre en
 * création. Tout passe par `useRangeEditing` (conflits, fin explicite,
 * écriture groupée) ; les relevés mis à jour redessinent le graphe par le
 * chemin habituel de `useGraph`, qui garde la plage visible et le zoom.
 */
import { computed, onUnmounted, watch } from 'vue';
import type { PixiApp, PlotHit } from '@actograph/graph';
import { useObservation } from 'src/composables/use-observation';
import { useRangeEditing } from 'src/composables/use-range-editing';
import { useWindowSync } from 'src/composables/use-window-sync';
import { isWeb } from 'src/platform/runtime';
import { isObservationMutationBlocked } from '@utils/observation-mutation-guard';
import { resolvePlotEditTarget } from 'src/utils/graph-plot-edit';

export const useGraphPlotEditing = (getPixiApp: () => PixiApp | null) => {
  const observation = useObservation();
  const rangeEditing = useRangeEditing();
  const windowSync = useWindowSync();

  const enabled = computed(() => {
    const current = observation.sharedState.currentObservation;
    if (!current?.id || current.meta?.entryMode !== 'manual') return false;
    if (observation.sharedState.readOnlyObservation) return false;
    if (isObservationMutationBlocked(current.id)) return false;
    return !isWeb || windowSync.canEdit(current.id);
  });

  let editing = false;

  const onPlotClick = async (hit: PlotHit) => {
    if (!enabled.value || editing) return;
    const target = resolvePlotEditTarget(hit, rangeEditing.stateRanges.value, {
      timeKind: rangeEditing.timeKind.value,
      timeZone: rangeEditing.timeZone.value,
      durationOrigin: rangeEditing.durationOrigin.value,
    });
    if (!target) return;
    editing = true;
    try {
      if (target.kind === 'edit') await rangeEditing.editRange(target.range);
      else await rangeEditing.openEditor(target.initial);
    } finally {
      editing = false;
    }
  };

  const listener = (hit: PlotHit) => {
    void onPlotClick(hit);
  };

  const stop = watch(
    [getPixiApp, enabled] as const,
    ([pixiApp, isEnabled], previous) => {
      const previousApp = previous?.[0] ?? null;
      if (previousApp && previousApp !== pixiApp) {
        previousApp.events.off('plotClick', listener);
        previousApp.setPlotInteraction(false);
      }
      if (!pixiApp) return;
      pixiApp.events.off('plotClick', listener);
      if (isEnabled) pixiApp.events.on('plotClick', listener);
      pixiApp.setPlotInteraction(isEnabled);
    },
    { immediate: true },
  );

  onUnmounted(() => {
    stop();
    const pixiApp = getPixiApp();
    pixiApp?.events.off('plotClick', listener);
  });

  return { enabled, onPlotClick };
};
