import { computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useObservation } from 'src/composables/use-observation';
import type { ChronicleInterfaceId } from '@actograph/core';
import {
  ATELIER_ROUTE_NAME,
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
  /** Libellé pour revenir à cette étape depuis une page hors du menu. */
  backLabel?: string;
}

/** Page ouverte hors du menu : par où revenir, et les pages entre lesquelles passer. */
export interface ChronicleNavDetour {
  back: ChronicleNavStep;
  steps: ChronicleNavStep[];
}

/**
 * Single source of truth for the chronicle workflow navigation steps.
 *
 * Used by both the drawer side-menu and the ActiveChronicle card
 * so the routes, disabled states and tooltips are always consistent.
 *
 * Le menu ne dépend que du type de la chronique (`useChronicleInterface`), jamais
 * de la page affichée : les étapes de son interface, puis « Statistiques »,
 * précédées d'une entrée vers l'Atelier si le type le propose sans s'y ouvrir.
 *
 * Une page d'une autre interface que le type propose reste accessible (boutons
 * de l'Atelier, adresse, bouton Précédent). Si elle n'est pas au menu, `detour`
 * donne le retour et les pages voisines, affichés sous le bandeau
 * (`InterfaceDetourBar`). Si le type ne la propose pas, la chronique revient à
 * sa page habituelle.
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

  // Page d'une interface que le type ne propose pas : adresse tapée, bouton
  // Précédent, mais aussi chronique ouverte ou convertie depuis cette page.
  const redirectRouteName = computed<string | null>(() => {
    const current = observation.sharedState.currentObservation;
    if (observation.sharedState.loading || !current) return null;
    const pageInterface = chronicleInterface.pageInterface.value;
    if (!pageInterface || chronicleInterface.offersInterface(pageInterface)) return null;
    return resolveHomeRouteName(current);
  });
  watch(redirectRouteName, (name) => {
    if (name) void router.replace({ name });
  });

  /** Étapes de chaque interface, et entrées communes. */
  const allSteps = computed(() => {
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
      backLabel: t('chronicle.backToAtelier'),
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
    // Entrées du menu vers une interface où la chronique ne s'ouvre pas ;
    // l'interface complète s'ouvre par les boutons de l'Atelier (`FullInterfaceButton`).
    const switchSteps: Record<ChronicleInterfaceId, ChronicleNavStep[]> = {
      atelier: [{
        ...atelier,
        secondary: true,
        tooltip: t('chronicle.atelierTooltip'),
        run: () => chronicleInterface.setChronicleInterface('atelier'),
      }],
      full: [],
    };
    return { interfaceSteps, switchSteps, statistics };
  });

  const steps = computed<ChronicleNavStep[]>(() => {
    const { interfaceSteps, switchSteps, statistics } = allSteps.value;
    return [
      ...chronicleInterface.switchableInterfaces.value.flatMap((id) => switchSteps[id]),
      ...interfaceSteps[chronicleInterface.chronicleInterface.value],
      statistics,
    ];
  });

  const detour = computed<ChronicleNavDetour | null>(() => {
    const page = chronicleInterface.pageInterface.value;
    if (!hasObservation.value || !page || !chronicleInterface.offersInterface(page)) return null;
    const { interfaceSteps } = allSteps.value;
    const pages = interfaceSteps[page].filter((step) => !steps.value.some((entry) => entry.key === step.key));
    return pages.length ? { back: interfaceSteps[chronicleInterface.chronicleInterface.value][0], steps: pages } : null;
  });

  const navigateTo = (step: ChronicleNavStep) => {
    if (step.disabled) return;
    if (step.run) {
      void step.run();
      return;
    }
    router.push(step.route);
  };

  return {
    steps,
    detour,
    hasObservation,
    hasReadings,
    navigateTo,
    replaceWithChronicleHome() {
      return router.replace({ name: resolveHomeRouteName(observation.sharedState.currentObservation) });
    },
    async openFromProject(requested?: string) {
      const current = observation.sharedState.currentObservation;
      if (!current) return;
      const preferred = resolveOpeningRouteName(current);
      const fallback = preferred ?? (hasReadings.value ? 'user_analyse' : 'user_protocol');
      // Les flèches conservent l'étape si elle figure au menu de la nouvelle
      // chronique. Un détour de l'interface complète ne s'impose pas à un Parcours.
      const step = steps.value.find((s) => s.route.name === requested && !s.disabled);
      await router.push({ name: step?.route.name ?? fallback });
    },
    openPreferredScreen: chronicleInterface.openPreferredScreen,
  };
};
