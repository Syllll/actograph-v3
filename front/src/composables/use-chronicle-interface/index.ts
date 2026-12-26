/**
 * Interface de travail de la chronique ouverte (Atelier ou interface
 * complète).
 *
 * Le type de la chronique dit quelles interfaces elle propose et dans laquelle
 * elle s'ouvre (`@actograph/core`). Le type seul décide donc du menu, sur toutes
 * les pages. Ouvrir une page d'une autre interface proposée est un détour : le
 * menu ne change pas, rien n'est enregistré, et la page dit comment en revenir
 * (`InterfaceDetourBar`). Ne l'importent que la navigation (`use-chronicle-navigation`), les
 * actions de chronique, la restauration web, le routeur et les boutons de
 * bascule (test : `src/chronicle-types/chronicle-type-guard.test.ts`).
 */
import { computed } from 'vue';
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
  resolveOpeningRouteName,
} from './routes';
import { useObservation } from 'src/composables/use-observation';

export * from './routes';

export const useChronicleInterface = () => {
  const router = useRouter();
  const observation = useObservation();

  /** Vrai si le type de la chronique ouverte propose cette interface. */
  const offersInterface = (id: ChronicleInterfaceId): boolean =>
    chronicleOffersInterface(observation.sharedState.currentObservation, id);

  /** Interface de la chronique ouverte, quelle que soit la page : celle du menu. */
  const chronicleInterface = computed<ChronicleInterfaceId>(() =>
    resolveChronicleInterface(observation.sharedState.currentObservation));

  /** Interface à laquelle appartient la page affichée, `null` pour une page commune. */
  const pageInterface = computed<ChronicleInterfaceId | null>(() =>
    interfaceOfRoute(router.currentRoute.value?.name));

  /** Autres interfaces proposées par le type. */
  const switchableInterfaces = computed<ChronicleInterfaceId[]>(() =>
    chronicleInterfaces(observation.sharedState.currentObservation)
      .filter((id) => id !== chronicleInterface.value));

  /** Ouvre une page d'une interface, par `target` ou sa page de bascule, si le type la propose. */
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
    pageInterface,
    switchableInterfaces,
    offersInterface,
    setChronicleInterface,
    openPreferredScreen,
  };
};
