import { computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useObservation } from 'src/composables/use-observation';
import {
  ATELIER_REPLACED_ROUTE_NAMES,
  ATELIER_ROUTE_NAME,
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
 * Seul endroit du menu qui tient compte de l'écran préféré de la chronique
 * (`useChronicleInterface`) : avec l'Atelier, le menu présente « Atelier » et
 * « Statistiques » ; sinon une entrée « Atelier » en tête pour une chronique
 * éligible, puis les étapes habituelles.
 *
 * Arriver sur une page vaut choix de l'écran (bouton Précédent du
 * navigateur, adresse tapée) : l'Atelier écrit la préférence `parcours`, une
 * page de l'interface complète qu'il remplace l'efface. Menu et page
 * concordent ainsi toujours.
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
      const preference = chronicleInterface.chronicleInterface.value;
      if (name === ATELIER_ROUTE_NAME && preference !== 'parcours') {
        chronicleInterface.writeChronicleInterface('parcours');
      } else if (preference === 'parcours' && typeof name === 'string' && ATELIER_REPLACED_ROUTE_NAMES.includes(name)) {
        chronicleInterface.writeChronicleInterface(null);
      }
    },
  );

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
    if (chronicleInterface.chronicleInterface.value === 'parcours') {
      return [atelier, statistics];
    }
    const extra: ChronicleNavStep[] = chronicleInterface.canUseAtelier.value
      ? [{
        ...atelier,
        secondary: true,
        tooltip: t('chronicle.atelierTooltip'),
        run: () => chronicleInterface.setChronicleInterface('parcours'),
      }]
      : [];
    return [
      ...extra,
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
   * Après l'ouverture d'une chronique depuis une liste : l'Atelier si c'est
   * son écran ; sinon rien ne change (la page en cours reste affichée).
   */
  const openPreferredScreen = async (): Promise<void> => {
    if (chronicleInterface.chronicleInterface.value !== 'parcours') return;
    if (router.currentRoute.value?.name === ATELIER_ROUTE_NAME) return;
    await router.push({ name: ATELIER_ROUTE_NAME });
  };

  return {
    steps,
    hasObservation,
    hasReadings,
    navigateTo,
    openPreferredScreen,
  };
};
