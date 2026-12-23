/**
 * Lecture pure de l'écran préféré d'une chronique (`observation.meta.interface`)
 * et pages qui en découlent. Voir `index.ts` pour les règles d'usage.
 */
import { normalizeChronicleInterface, type ChronicleInterface } from '@actograph/core';

export type { ChronicleInterface };

/** Route de l'Atelier. */
export const ATELIER_ROUTE_NAME = 'user_atelier';

/** Étapes de l'interface complète que l'Atelier remplace dans le menu. */
export const ATELIER_REPLACED_ROUTE_NAMES: readonly string[] = [
  'user_protocol',
  'user_observation',
  'user_analyse',
];

type ObservationLike = {
  mode?: string | null;
  meta?: unknown;
} | null | undefined;

/**
 * L'Atelier peut afficher toute chronique (saisie manuelle ou en direct,
 * calendrier ou chronomètre) : il s'appuie sur ce que les briques savent déjà
 * faire de chacune. Seule l'absence de chronique l'exclut ici ; la lecture
 * seule est traitée par `canUseAtelier`.
 */
export function isAtelierEligible(observation: ObservationLike): boolean {
  return !!observation;
}

/**
 * Préférence effective : celle de `meta.interface` pour une chronique
 * éligible, `null` (interface complète) sinon.
 */
export function resolveChronicleInterface(observation: ObservationLike): ChronicleInterface | null {
  return isAtelierEligible(observation) ? normalizeChronicleInterface(observation?.meta) : null;
}

/**
 * Page ouverte après la création d'une chronique : l'Atelier quand le `meta`
 * de création pose la préférence pour une chronique éligible, sinon la page
 * habituelle (`fallback`), inchangée.
 */
export function resolveCreationRouteName(
  created: { mode?: string | null; meta?: unknown },
  fallback: string,
): string {
  return resolveChronicleInterface(created) === 'parcours' ? ATELIER_ROUTE_NAME : fallback;
}

/**
 * Page à afficher après une restauration web : la page de l'adresse, sauf
 * une étape remplacée par l'Atelier (chronique Parcours) ou l'Atelier pour
 * une chronique sans la préférence (son tableau de bord habituel,
 * Observation).
 */
export function resolveRestoredRouteName(page: string, observation: ObservationLike): string {
  const preference = resolveChronicleInterface(observation);
  if (preference === 'parcours' && ATELIER_REPLACED_ROUTE_NAMES.includes(page)) return ATELIER_ROUTE_NAME;
  if (preference === null && page === ATELIER_ROUTE_NAME) return 'user_observation';
  return page;
}

