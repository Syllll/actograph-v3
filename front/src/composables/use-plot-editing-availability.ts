/**
 * Disponibilité de l'écriture des relevés depuis le graphe et ses éditeurs, et
 * sa raison : la règle commune des outils du graphe (`useGraphTools`), du clic
 * sur le tracé (`useGraphPlotEditing`), de l'édition des plages
 * (`useRangeEditing`) et des événements (`useEventEditing`).
 */
import { computed } from 'vue';
import { readAdjustmentConsent, ReadingTypeEnum, resolveGraphEditingPolicy } from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { useWindowSync } from 'src/composables/use-window-sync';
import { isWeb } from 'src/platform/runtime';
import { isObservationMutationBlocked } from '@utils/observation-mutation-guard';

/**
 * Pourquoi l'édition n'est pas possible :
 * - `none` : pas de chronique, ou une chronique enregistrée sans relevé de début ;
 * - `locked` : lecture seule ou opération en cours ;
 * - `recording` : session d'enregistrement ouverte, pause comprise ;
 * - `consent` : avertissement d'ajustement pas encore accepté.
 *
 * `null` : l'édition est disponible.
 */
export type PlotEditingBlock = 'none' | 'locked' | 'recording' | 'consent' | null;

/** Disponibilité de l'édition (lecture seule de l'état, n'écoute pas le graphe). */
export const usePlotEditingAvailability = () => {
  const observation = useObservation();
  const windowSync = useWindowSync();

  const block = computed<PlotEditingBlock>(() => {
    const { currentObservation: current, readOnlyObservation, isPlaying, startTime } = observation.sharedState;
    if (!current?.id) return 'none';
    if (readOnlyObservation || isObservationMutationBlocked(current.id)) return 'locked';
    if (isWeb && !windowSync.canEdit(current.id)) return 'locked';
    // Pas `isActive` : le temps écoulé suit aussi la simple lecture d'une vidéo.
    if (isPlaying || startTime != null) return 'recording';
    if (!resolveGraphEditingPolicy(current).consent) return null;
    // Une saisie manuelle peut précéder son Début ; un enregistrement, non.
    const hasStart = observation.readings.sharedState.currentReadings
      .some((reading) => reading.type === ReadingTypeEnum.START);
    if (!hasStart) return 'none';
    return readAdjustmentConsent(current.meta) ? null : 'consent';
  });
  const enabled = computed(() => block.value === null);
  return { enabled, block };
};
