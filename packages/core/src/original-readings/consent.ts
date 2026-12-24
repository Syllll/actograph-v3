import { READINGS_ADJUSTMENT_META_KEY } from './types';

const READINGS_ADJUSTMENT_VERSION = 1;

/** Acceptation de l'avertissement d'ajustement, ou `null` si elle est absente ou invalide. */
export function readAdjustmentConsent(meta: unknown): { acceptedAt: Date } | null {
  const stored = (meta as Record<string, unknown> | null | undefined)?.[READINGS_ADJUSTMENT_META_KEY] as
    | { v?: unknown; acceptedAt?: unknown }
    | null
    | undefined;
  if (stored?.v !== READINGS_ADJUSTMENT_VERSION || typeof stored.acceptedAt !== 'string') return null;
  const acceptedAt = new Date(stored.acceptedAt);
  return Number.isFinite(acceptedAt.getTime()) ? { acceptedAt } : null;
}

/** Valeur de `meta.readingsAdjustment` pour une acceptation donnée à l'instant `now`. */
export function writeAdjustmentConsent(now: Date): Record<string, unknown> {
  return { v: READINGS_ADJUSTMENT_VERSION, acceptedAt: now.toISOString() };
}
