import { computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useObservation } from 'src/composables/use-observation';
import type { ChronicleInterfaceId } from '@actograph/core';
import {
  ATELIER_ROUTE_NAME,
  interfaceOfRoute,
  resolveHomeRouteName,
  resolveOpeningRouteName,
  useChronicleInterface,
} from 'src/composables/use-chronicle-interface';

export interface ChronicleNavStep {
  key: string;
  label: string;
  icon: string;
  route: { name: string };
  isActive: () => boolean;
  disabled: boolean;
  tooltip: string;
  /** Entrée en marge des étapes (carte de l'accueil, barre mobile) ; le menu latéral l'affiche comme les autres. */
  secondary?: boolean;
  /** Action à la place de la simple navigation vers `route`. */
  run?: () => void | Promise<void>;
}

/**
 * Single source of truth for the chronicle workflow navigation steps.
 *
 * Used by both the drawer side-menu and the ActiveChronicle card
 * so the routes, disabled states and tooltips are always consistent.
 *
 * Le menu suit les interfaces du type de la chronique
 * (`useChronicleInterface`) : les étapes de l'interface courante, puis
 * « Statistiques », précédées d'une entrée vers l'Atelier si le type le
 * propose et qu'il n'est pas l'interface courante.
 *
 * Arriver sur une page vaut choix de l'interface (bouton Précédent du
 * navigateur, adresse tapée) si le type la propose ; sinon la chronique
 * revient à sa page habituelle et rien n'est écrit. Menu et page concordent
 * ainsi toujours.
 */
export const useChronicleNavigation = () => {
  const router = useRouter();
  const observation = useObservation();
  const chronicleInterface = useChronicleInterface();
  const { t, locale } = useI18n();

  const hasObservation = computed(
    () => !!observation.sharedState.currentObservation,
  );

  const hasReadings = computed(
    () => observation.readings.sharedState.currentReadings.length > 0,
  );

  watch(
    () => router.currentRoute.value?.name,
    (name) => {
      if (observation.sharedState.loading || !observation.sharedState.currentObservation) return;
      const pageInterface = interfaceOfRoute(name);
      // Sans effet si c'est l'interface courante ou si le type ne la propose pas.
      if (pageInterface) chronicleInterface.writeChronicleInterface(pageInterface);
    },
  );

  // Page d'une interface que le type ne propose pas : adresse tapée, bouton
  // Précédent, mais aussi chronique ouverte ou convertie depuis cette page.
  const redirectRouteName = computed<string | null>(() => {
    const current = observation.sharedState.currentObservation;
    if (observation.sharedState.loading || !current) return null;
    const pageInterface = interfaceOfRoute(router.currentRoute.value?.name);
    if (!pageInterface || chronicleInterface.offersInterface(pageInterface)) return null;
    return resolveHomeRouteName(current);
  });
  watch(redirectRouteName, (name) => {
    if (name) void router.replace({ name });
  });

  const steps = computed<ChronicleNavStep[]>(() => {
    void locale.value;
    const noChronicle = t('chronicle.tooltipNoChronicle');
    const noReadings = t('chronicle.tooltipNoReadings');
    const statistics: ChronicleNavStep = {
      key: 'statistics',
      label: t('chronicle.navStatistics'),
      icon: 'mdi-chart-box',
      route: { name: 'user_statistics' },
      isActive: () => router.currentRoute.value.name === 'user_statistics',
      disabled: !hasObservation.value || !hasReadings.value,
      tooltip: !hasObservation.value
        ? noChronicle
        : !hasReadings.value
          ? noReadings
          : '',
    };
    const atelier: ChronicleNavStep = {
      key: 'atelier',
      label: t('chronicle.navAtelier'),
      icon: 'mdi-timeline-text-outline',
      route: { name: ATELIER_ROUTE_NAME },
      isActive: () => router.currentRoute.value.name === ATELIER_ROUTE_NAME,
      disabled: !hasObservation.value,
      tooltip: !hasObservation.value ? noChronicle : '',
    };
    const full: ChronicleNavStep[] = [
      {
        key: 'protocol',
        label: t('chronicle.navProtocol'),
        icon: 'mdi-flask-outline',
        route: { name: 'user_protocol' },
        isActive: () => router.currentRoute.value.name === 'user_protocol',
        disabled: !hasObservation.value,
        tooltip: !hasObservation.value ? noChronicle : '',
      },
      {
        key: 'observation',
        label: t('chronicle.navObservation'),
        icon: 'mdi-binoculars',
        route: { name: 'user_observation' },
        isActive: () => router.currentRoute.value.name === 'user_observation',
        disabled: !hasObservation.value,
        tooltip: !hasObservation.value ? noChronicle : '',
      },
      {
        key: 'graph',
        label: t('chronicle.navGraph'),
        icon: 'mdi-chart-line',
        route: { name: 'user_analyse' },
        isActive: () => router.currentRoute.value.name === 'user_analyse',
        disabled: !hasObservation.value || !hasReadings.value,
        tooltip: !hasObservation.value
          ? noChronicle
          : !hasReadings.value
            ? noReadings
            : '',
      },
    ];
    const interfaceSteps: Record<ChronicleInterfaceId, ChronicleNavStep[]> = { atelier: [atelier], full };
    // Entrées de bascule du menu ; le retour à l'interface complète se fait
    // par les boutons de l'Atelier (`FullInterfaceButton`).
    const switchSteps: Record<ChronicleInterfaceId, ChronicleNavStep[]> = {
      atelier: [{
        ...atelier,
        secondary: true,
        tooltip: t('chronicle.atelierTooltip'),
        run: () => chronicleInterface.setChronicleInterface('atelier'),
      }],
      full: [],
    };
    return [
      ...chronicleInterface.switchableInterfaces.value.flatMap((id) => switchSteps[id]),
      ...interfaceSteps[chronicleInterface.chronicleInterface.value],
      statistics,
    ];
  });

  const navigateTo = (step: ChronicleNavStep) => {
    if (step.disabled) return;
    if (step.run) {
      void step.run();
      return;
    }
    router.push(step.route);
  };

  /**
   * Après l'ouverture d'une chronique depuis une liste : la page d'arrivée de
   * son interface si elle en a une (l'Atelier) ; sinon rien ne change (la page
   * en cours reste affichée).
   */
  const openPreferredScreen = async (): Promise<void> => {
    const current = observation.sharedState.currentObservation;
    const name = current && resolveOpeningRouteName(current);
    if (!name || router.currentRoute.value?.name === name) return;
    await router.push({ name });
  };

  return {
    steps,
    hasObservation,
    hasReadings,
    navigateTo,
    openPreferredScreen,
  };
};
