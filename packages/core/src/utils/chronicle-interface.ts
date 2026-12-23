/**
 * Écran préféré d'une chronique (`observation.meta.interface`).
 *
 * La préférence choisit seulement l'écran d'arrivée et le menu de la
 * chronique ; elle ne change ni vocabulaire, ni valeur par défaut, ni calcul,
 * ni rendu. Seule la navigation du front la lit (voir
 * `front/src/composables/use-chronicle-interface/`).
 */

/** Clé de `observation.meta`. */
export const CHRONICLE_INTERFACE_META_KEY = 'interface' as const;

/** Écrans proposés en plus de l'interface complète (clé absente). */
export const CHRONICLE_INTERFACES = ['parcours'] as const;
export type ChronicleInterface = (typeof CHRONICLE_INTERFACES)[number];

/**
 * Lit la préférence dans un `meta` d'observation : `'parcours'`, ou `null`
 * (interface complète) pour une clé absente ou toute autre valeur.
 */
export function normalizeChronicleInterface(meta: unknown): ChronicleInterface | null {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>)[CHRONICLE_INTERFACE_META_KEY];
  return typeof value === 'string' && (CHRONICLE_INTERFACES as readonly string[]).includes(value)
    ? (value as ChronicleInterface)
    : null;
}
