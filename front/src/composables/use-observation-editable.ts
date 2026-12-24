/**
 * Vrai si la chronique ouverte peut être modifiée ici : ni lecture seule, ni
 * opération en cours (suppression), et cette fenêtre a le droit d'écrire.
 * Garde commune du choix de l'interface et du changement de type.
 */
import { computed } from 'vue';
import { useObservation } from 'src/composables/use-observation';
import { useWindowSync } from 'src/composables/use-window-sync';
import { isObservationMutationBlocked } from 'src/utils/observation-mutation-guard';

export const useObservationEditable = () => {
  const observation = useObservation();
  const windowSync = useWindowSync();

  return computed(() => {
    const current = observation.sharedState.currentObservation;
    if (!current?.id) return false;
    if (observation.sharedState.readOnlyObservation) return false;
    if (isObservationMutationBlocked(current.id)) return false;
    return windowSync.canEdit(current.id);
  });
};
