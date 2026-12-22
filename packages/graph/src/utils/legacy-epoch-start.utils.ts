/**
 * START hérité d'anciennes corrections mobiles : enregistré à l'époque Unix
 * (1970-01-01T00:00:00Z), loin avant les relevés réels.
 *
 * Seule cette sentinelle est reconnue : un START dans la première seconde de
 * 1970, suivi d'un premier relevé plus d'un an après. Une chronique ancienne
 * légitime (avant 1970, instants négatifs) n'est jamais concernée, pas plus
 * qu'une chronique qui commence réellement le 1er janvier 1970.
 *
 * Module pur : aucune dépendance à PixiJS.
 */

/** Fenêtre de la sentinelle : première seconde de l'époque Unix. */
export const LEGACY_EPOCH_START_MAX_MS = 1000;
/** Écart minimal avec le premier relevé réel pour parler de sentinelle. */
export const LEGACY_EPOCH_START_MIN_GAP_MS = 365 * 24 * 60 * 60 * 1000;

export function isLegacyEpochStart(startMs: number, firstNonStartMs: number | null): boolean {
  if (firstNonStartMs === null || !Number.isFinite(firstNonStartMs)) return false;
  if (!(startMs >= 0 && startMs <= LEGACY_EPOCH_START_MAX_MS)) return false;
  return firstNonStartMs - startMs > LEGACY_EPOCH_START_MIN_GAP_MS;
}
