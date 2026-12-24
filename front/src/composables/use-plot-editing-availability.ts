/**
 * Disponibilité de l'écriture des plages et des événements datés dans la
 * chronique courante, et sa raison : la règle commune du clic sur le graphe
 * (`useGraphPlotEditing`), de l'édition des plages (`useRangeEditing`) et des
 * événements (`useEventEditing`).
 */
import { computed } from 'vue';
import { isManualEntry } from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { useWindowSync } from 'src/composables/use-window-sync';
import { isWeb } from 'src/platform/runtime';
import { isObservationMutationBlocked } from '@utils/observation-mutation-guard';

/**
 * Pourquoi l'édition n'est pas possible : pas de chronique, chronique
 * enregistrée en direct (`live`, ses relevés se saisissent dans la page
 * Observation), lecture seule ou opération en cours (`locked`). `null` :
 * l'édition est disponible.
 */
export type PlotEditingBlock = 'none' | 'live' | 'locked' | null;

/** Disponibilité de l'édition (lecture seule de l'état, n'écoute pas le graphe). */
export const usePlotEditingAvailability = () => {
  const observation = useObservation();
  const windowSync = useWindowSync();

  const block = computed<PlotEditingBlock>(() => {
    const current = observation.sharedState.currentObservation;
    if (!current?.id) return 'none';
    if (!isManualEntry(current)) return 'live';
    if (observation.sharedState.readOnlyObservation) return 'locked';
    if (isObservationMutationBlocked(current.id)) return 'locked';
    return !isWeb || windowSync.canEdit(current.id) ? null : 'locked';
  });
  const enabled = computed(() => block.value === null);
  return { enabled, block };
};
