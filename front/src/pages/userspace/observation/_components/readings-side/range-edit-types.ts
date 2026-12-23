/*
 * Types du dialogue d'édition d'une plage, hors du fichier .vue pour que les
 * modules TypeScript puissent les importer (le shim `*.vue` n'expose que le
 * composant par défaut).
 */
import type { RangeEdit } from '@actograph/core';

/** Catégorie proposée : seules ses observables d'état sont listées. */
export interface RangeCategoryOption {
  categoryId: string;
  categoryName: string;
  group: string | null;
  observableNames: string[];
  /** Plages de la catégorie (début et intitulé), pour les suggestions et la fin implicite. */
  ranges?: Array<{ rangeId: string; observableName: string; start: Date }>;
}

/** Valeurs initiales ; `rangeId` présent : modification d'une plage existante. */
export interface RangeEditInitial {
  rangeId?: string | null;
  categoryId?: string | null;
  observableName?: string | null;
  start?: Date | null;
  end?: Date | null;
}

/**
 * Écritures à faire avec la plage, seulement une fois l'ajustement accepté
 * (`useRangeEditing` les exécute juste avant d'écrire les relevés) : créer
 * l'intitulé s'il est nouveau, donner une couleur à l'intitulé.
 */
export interface RangeSaveIntent {
  /** L'intitulé `edit.observableName` n'existe pas encore dans la catégorie. */
  createObservable?: boolean;
  /** Couleur à donner à l'intitulé. */
  observableColor?: string | null;
}

export type RangeEditDialogResult =
  | ({ action: 'save'; edit: RangeEdit } & RangeSaveIntent)
  | { action: 'delete'; rangeId: string };
