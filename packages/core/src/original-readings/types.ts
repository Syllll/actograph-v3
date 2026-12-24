/**
 * Relevés d'origine : copie des relevés prise avant le premier ajustement fait
 * sur le graphe, gardée dans `meta.originalReadings` et jamais mise à jour.
 *
 * Voir `docs/plans/20261224-ajuster-annoter-graphe.md`, sections 3.2, 3.5 et 4.
 */
import type { IReading } from '../types';

export const ORIGINAL_READINGS_META_KEY = 'originalReadings';
export const ORIGINAL_READINGS_VERSION = 1;
export const READINGS_ADJUSTMENT_META_KEY = 'readingsAdjustment';

/** Un relevé d'origine : son contenu, sans identifiant. */
export interface OriginalReading {
  type: string;
  name: string | null;
  ms: number;
  description: string | null;
  sortOrder: number | null;
}

export interface OriginalReadingsSnapshot {
  frozenAt: Date;
  readings: OriginalReading[];
}

/** Comparaison par contenu (type, nom, instant, description) entre l'origine et les relevés courants. */
export interface OriginalDiff {
  /** Relevés d'origine présents à l'identique. */
  kept: number;
  /** Relevés d'origine absents aujourd'hui : « Rétablir » les recrée. */
  missing: OriginalReading[];
  /** Relevés courants absents de l'origine : « Rétablir » les supprime. */
  extra: Array<{ ref: string; reading: IReading }>;
}
