/**
 * Interface de travail de la chronique ouverte (Atelier ou interface
 * complète) et bascule réversible.
 *
 * Le type de la chronique dit quelles interfaces elle propose ; la préférence
 * enregistrée choisit parmi elles. Lecture et écriture passent par les
 * fonctions de `@actograph/core`. Elle ne change que l'écran d'arrivée et le
 * menu : ne l'importent que la navigation (`use-chronicle-navigation`), les
 * actions de chronique, la restauration web, le routeur et les boutons de
 * bascule (test : `src/chronicle-types/chronicle-type-guard.test.ts`).
 */
import { computed } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import {
  chronicleInterfaceMetaPatch,
  chronicleInterfaces,
  chronicleOffersInterface,
  resolveChronicleInterface,
  type ChronicleInterfaceId,
} from '@actograph/core';
import { CHRONICLE_INTERFACE_ROUTES } from './routes';
import { useObservation } from 'src/composables/use-observation';
import { useObservationEditable } from 'src/composables/use-observation-editable';
import { observationService } from '@services/observations/index.service';
import {
  mergeMetaIfSameObservation,
  observationGraphMetaPersistQueue,
} from 'src/utils/observation-meta-update';

export * from './routes';

export const useChronicleInterface = () => {
  const router = useRouter();
  const { t } = useI18n();
  const observation = useObservation();
  const editable = useObservationEditable();

  /** Interface courante ; l'interface complète sans chronique ouverte. */
  const chronicleInterface = computed<ChronicleInterfaceId>(() =>
    resolveChronicleInterface(observation.sharedState.currentObservation));

  /** Autres interfaces proposées par le type, si la chronique est modifiable ici. */
  const switchableInterfaces = computed<ChronicleInterfaceId[]>(() =>
    editable.value
      ? chronicleInterfaces(observation.sharedState.currentObservation)
        .filter((id) => id !== chronicleInterface.value)
      : []);

  /** Vrai si le type de la chronique ouverte propose cette interface. */
  const offersInterface = (id: ChronicleInterfaceId): boolean =>
    chronicleOffersInterface(observation.sharedState.currentObservation, id);

  /**
   * Écrit la préférence par la file de persistance du `meta`, comme
   * `readingsView`. Rien n'est écrit si le type ne propose pas l'interface, si
   * la chronique est en lecture seule ou occupée, ou si son type est en train
   * de changer. Si l'enregistrement échoue, l'état local est rétabli et une
   * notification le dit. Vrai si la préférence locale a changé.
   */
  const writeChronicleInterface = (value: ChronicleInterfaceId): boolean => {
    const current = observation.sharedState.currentObservation;
    if (!current?.id || !editable.value) return false;
    if (observationGraphMetaPersistQueue.isExclusive(current.id)) return false;
    const patch = chronicleInterfaceMetaPatch(current, value);
    if (!patch) return false;
    const currentMeta: Record<string, unknown> = current.meta ?? {};
    const previous = Object.fromEntries(Object.keys(patch).map((key) => [key, currentMeta[key] ?? null]));
    observation.sharedState.currentObservation = {
      ...current, meta: { ...currentMeta, ...patch },
    } as typeof observation.sharedState.currentObservation;
    void observationGraphMetaPersistQueue.schedule(current.id, patch, async (id, payload) => {
      try {
        const updated = await observationService.update(Number(id), { meta: payload });
        if (observationGraphMetaPersistQueue.hasPending(id)) return;
        const merged = mergeMetaIfSameObservation(observation.sharedState.currentObservation, id, updated?.meta);
        if (merged) observation.sharedState.currentObservation = merged as typeof observation.sharedState.currentObservation;
      } catch (error) {
        console.error('Failed to persist chronicle interface:', error);
        Notify.create({ type: 'negative', message: t('atelierUi.interfaceSaveFailed') });
        // Rétablit la préférence locale si rien d'autre ne l'a changée entre-temps.
        const latest = observation.sharedState.currentObservation;
        if (latest?.id === id && resolveChronicleInterface(latest) === value
          && !observationGraphMetaPersistQueue.hasPending(id)) {
          observation.sharedState.currentObservation = {
            ...latest, meta: { ...(latest.meta ?? {}), ...previous },
          } as typeof observation.sharedState.currentObservation;
        }
      }
    });
    return true;
  };

  /**
   * Passe à une interface, puis ouvre `target` ou sa page de bascule. Rien ne
   * s'ouvre si la bascule est impossible : menu et page ne concorderaient plus.
   */
  const setChronicleInterface = async (value: ChronicleInterfaceId, target?: string): Promise<void> => {
    if (!observation.sharedState.currentObservation?.id) return;
    if (chronicleInterface.value !== value && !writeChronicleInterface(value)) return;
    const hasReadings = observation.readings.sharedState.currentReadings.length > 0;
    await router.push({ name: target ?? CHRONICLE_INTERFACE_ROUTES[value].switchTarget(hasReadings) });
  };

  return {
    chronicleInterface,
    switchableInterfaces,
    offersInterface,
    writeChronicleInterface,
    setChronicleInterface,
  };
};
