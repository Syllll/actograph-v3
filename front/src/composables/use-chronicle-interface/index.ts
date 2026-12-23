/**
 * Écran préféré d'une chronique (`observation.meta.interface`) : seul module
 * du front qui lit cette préférence.
 *
 * La préférence choisit l'écran d'arrivée et le menu de la chronique, rien
 * d'autre (voir docs/plans/20261223-atelier-parcours-Sylvain-Meylan.md). Ne
 * l'importent que la navigation (`use-chronicle-navigation`), les actions de
 * chronique (`use-chronicle-actions`), la restauration web
 * (`platform/observation-session.ts`), le routeur et les boutons de bascule ;
 * un test de garde (`chronicle-interface-guard.test.ts`) le vérifie.
 */
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import {
  CHRONICLE_INTERFACE_META_KEY,
  normalizeChronicleInterface,
  type ChronicleInterface,
} from '@actograph/core';
import { ATELIER_ROUTE_NAME, isAtelierEligible, resolveChronicleInterface } from './routes';
import { useObservation } from 'src/composables/use-observation';
import { useWindowSync } from 'src/composables/use-window-sync';
import { observationService } from '@services/observations/index.service';
import { isObservationMutationBlocked } from 'src/utils/observation-mutation-guard';
import {
  mergeMetaIfSameObservation,
  observationGraphMetaPersistQueue,
} from 'src/utils/observation-meta-update';

export * from './routes';

/**
 * Préférence de la chronique courante et bascule réversible.
 */
export const useChronicleInterface = () => {
  const router = useRouter();
  const observation = useObservation();
  const windowSync = useWindowSync();

  const chronicleInterface = computed<ChronicleInterface | null>(() =>
    resolveChronicleInterface(observation.sharedState.currentObservation));

  /** Chronique éligible et modifiable ici (ni lecture seule, ni opération en cours). */
  const canUseAtelier = computed(() => {
    const current = observation.sharedState.currentObservation;
    if (!current?.id || !isAtelierEligible(current)) return false;
    if (observation.sharedState.readOnlyObservation) return false;
    if (isObservationMutationBlocked(current.id)) return false;
    return windowSync.canEdit(current.id);
  });

  /**
   * Écrit la préférence (`null` : interface complète) par la file de
   * persistance du `meta`, comme `readingsView`, puis ouvre l'Atelier ou,
   * pour l'interface complète, `target` (par défaut le Graphe s'il y a des
   * relevés, sinon le Protocole).
   */
  const setChronicleInterface = async (
    value: ChronicleInterface | null,
    target?: string,
  ): Promise<void> => {
    const current = observation.sharedState.currentObservation;
    if (!current?.id) return;
    if (value !== null && !canUseAtelier.value) return;
    const next = value === null ? null : normalizeChronicleInterface({ [CHRONICLE_INTERFACE_META_KEY]: value });
    if (normalizeChronicleInterface(current.meta) !== next) {
      const patch = { [CHRONICLE_INTERFACE_META_KEY]: next };
      observation.sharedState.currentObservation = {
        ...current, meta: { ...(current.meta ?? {}), ...patch },
      } as typeof observation.sharedState.currentObservation;
      void observationGraphMetaPersistQueue.schedule(current.id, patch, async (id, payload) => {
        try {
          const updated = await observationService.update(Number(id), { meta: payload });
          if (observationGraphMetaPersistQueue.hasPending(id)) return;
          const merged = mergeMetaIfSameObservation(observation.sharedState.currentObservation, id, updated?.meta);
          if (merged) observation.sharedState.currentObservation = merged as typeof observation.sharedState.currentObservation;
        } catch (error) {
          console.error('Failed to persist chronicle interface:', error);
        }
      });
    }
    const name = next === 'parcours'
      ? ATELIER_ROUTE_NAME
      : target ?? (observation.readings.sharedState.currentReadings.length > 0 ? 'user_analyse' : 'user_protocol');
    await router.push({ name });
  };

  return {
    chronicleInterface,
    canUseAtelier,
    setChronicleInterface,
  };
};
