/**
 * Pages de chaque interface de travail (Atelier, interface complète). Les
 * interfaces qu'une chronique propose viennent de son type (`@actograph/core`) ;
 * ce registre dit seulement quelles pages leur correspondent. Le reste de la
 * navigation l'interroge et ne compare jamais un identifiant d'interface.
 */
import {
  CHRONICLE_INTERFACE_IDS,
  chronicleOffersInterface,
  resolveChronicleInterface,
  type ChronicleInterfaceId,
  type ChronicleObservationLike,
} from '@actograph/core';

/** Route de l'Atelier. */
export const ATELIER_ROUTE_NAME = 'user_atelier';

interface ChronicleInterfaceRoutes {
  /** Pages propres à l'interface ; les autres (accueil, statistiques) sont communes. */
  readonly pages: readonly string[];
  /** Page habituelle, quand une page d'une autre interface est demandée. */
  readonly home: string;
  /** Vrai si ouvrir ou créer une chronique mène directement à `home`. */
  readonly opensOnHome: boolean;
  /** Page ouverte par la bascule vers cette interface. */
  readonly switchTarget: (hasReadings: boolean) => string;
}

export const CHRONICLE_INTERFACE_ROUTES: Readonly<Record<ChronicleInterfaceId, ChronicleInterfaceRoutes>> = {
  atelier: {
    pages: [ATELIER_ROUTE_NAME],
    home: ATELIER_ROUTE_NAME,
    opensOnHome: true,
    switchTarget: () => ATELIER_ROUTE_NAME,
  },
  full: {
    pages: ['user_protocol', 'user_observation', 'user_analyse'],
    home: 'user_observation',
    opensOnHome: false,
    switchTarget: (hasReadings) => (hasReadings ? 'user_analyse' : 'user_protocol'),
  },
};

type ObservationLike = ChronicleObservationLike | null | undefined;

/** Interface à laquelle appartient une page, `null` pour une page commune. */
export function interfaceOfRoute(name: unknown): ChronicleInterfaceId | null {
  return CHRONICLE_INTERFACE_IDS.find((id) =>
    (CHRONICLE_INTERFACE_ROUTES[id].pages as readonly unknown[]).includes(name)) ?? null;
}

/** Page habituelle de la chronique, dans l'interface de son type. */
export function resolveHomeRouteName(observation: ObservationLike): string {
  return CHRONICLE_INTERFACE_ROUTES[resolveChronicleInterface(observation)].home;
}

/**
 * Page à ouvrir pour une chronique choisie ou créée : celle de son interface
 * si elle s'ouvre directement, sinon `null` (l'appelant garde sa page).
 */
export function resolveOpeningRouteName(observation: ObservationLike): string | null {
  const { opensOnHome, home } = CHRONICLE_INTERFACE_ROUTES[resolveChronicleInterface(observation)];
  return opensOnHome ? home : null;
}

/** Page ouverte après la création : celle de l'interface du type, sinon `fallback`. */
export function resolveCreationRouteName(created: ChronicleObservationLike, fallback: string): string {
  return resolveOpeningRouteName(created) ?? fallback;
}

/** Vrai pour une page commune où l'on reste dans l'interface d'où l'on vient. */
export function keepsInterface(name: unknown): boolean {
  return name === 'user_statistics';
}

/**
 * Page à afficher après une restauration web : la page de l'adresse, sauf si
 * elle appartient à une interface que le type de la chronique ne propose pas.
 */
export function resolveRestoredRouteName(page: string, observation: ObservationLike): string {
  const pageInterface = interfaceOfRoute(page);
  return pageInterface === null || chronicleOffersInterface(observation, pageInterface)
    ? page
    : resolveHomeRouteName(observation);
}
