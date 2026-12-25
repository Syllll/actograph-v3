/**
 * Interface de travail de la chronique ouverte (Atelier ou interface
 * complète).
 *
 * Le type de la chronique dit quelles interfaces elle propose et dans laquelle
 * elle s'ouvre (`@actograph/core`). Passer dans une autre est un détour : rien
 * n'est enregistré dans la chronique, et l'accueil ou une nouvelle ouverture
 * ramène à l'interface du type. Elle ne change que l'écran d'arrivée et le
 * menu : ne l'importent que la navigation (`use-chronicle-navigation`), les
 * actions de chronique, la restauration web, le routeur et les boutons de
 * bascule (test : `src/chronicle-types/chronicle-type-guard.test.ts`).
 */
import { computed, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  chronicleInterfaces,
  chronicleOffersInterface,
  resolveChronicleInterface,
  type ChronicleInterfaceId,
} from '@actograph/core';
import {
  CHRONICLE_INTERFACE_ROUTES,
  interfaceOfRoute,
  keepsInterface,
  resolveOpeningRouteName,
} from './routes';
import { useObservation } from 'src/composables/use-observation';

export * from './routes';

/** Interface de la dernière page propre visitée, gardée sur les pages qui la prolongent. */
const visited = shallowRef<{ observationId: number; interfaceId: ChronicleInterfaceId } | null>(null);

export const useChronicleInterface = () => {
  const router = useRouter();
  const observation = useObservation();

  /** Vrai si le type de la chronique ouverte propose cette interface. */
  const offersInterface = (id: ChronicleInterfaceId): boolean =>
    chronicleOffersInterface(observation.sharedState.currentObservation, id);

  /**
   * Interface courante : celle de la page affichée. Menu et page concordent
   * donc toujours, quelle que soit la façon d'y arriver.
   */
  const chronicleInterface = computed<ChronicleInterfaceId>(() => {
    const current = observation.sharedState.currentObservation;
    const route = router.currentRoute.value?.name;
    const pageInterface = interfaceOfRoute(route);
    if (pageInterface && offersInterface(pageInterface)) return pageInterface;
    const last = visited.value;
    return last && keepsInterface(route) && last.observationId === current?.id && offersInterface(last.interfaceId)
      ? last.interfaceId
      : resolveChronicleInterface(current);
  });

  watch(
    () => [router.currentRoute.value?.name, observation.sharedState.currentObservation?.id] as const,
    ([route, observationId]) => {
      if (keepsInterface(route)) return;
      const interfaceId = interfaceOfRoute(route);
      visited.value = interfaceId && observationId ? { observationId, interfaceId } : null;
    },
    { immediate: true },
  );

  /** Autres interfaces proposées par le type. */
  const switchableInterfaces = computed<ChronicleInterfaceId[]>(() =>
    chronicleInterfaces(observation.sharedState.currentObservation)
      .filter((id) => id !== chronicleInterface.value));

  /** Passe à une interface, par `target` ou sa page de bascule, si le type la propose. */
  const setChronicleInterface = async (value: ChronicleInterfaceId, target?: string): Promise<void> => {
    if (!observation.sharedState.currentObservation?.id || !offersInterface(value)) return;
    const hasReadings = observation.readings.sharedState.currentReadings.length > 0;
    await router.push({ name: target ?? CHRONICLE_INTERFACE_ROUTES[value].switchTarget(hasReadings) });
  };

  /**
   * Après l'ouverture d'une chronique (liste, fichier, cloud, exemple) : la page
   * d'arrivée de son interface si elle en a une (l'Atelier) ; sinon la page en
   * cours reste affichée.
   */
  const openPreferredScreen = async (): Promise<void> => {
    const current = observation.sharedState.currentObservation;
    const name = current && resolveOpeningRouteName(current);
    if (!name || router.currentRoute.value?.name === name) return;
    await router.push({ name });
  };

  return {
    chronicleInterface,
    switchableInterfaces,
    offersInterface,
    setChronicleInterface,
    openPreferredScreen,
  };
};
