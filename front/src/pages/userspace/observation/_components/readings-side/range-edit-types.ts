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
}

/** Valeurs initiales ; `rangeId` présent : modification d'une plage existante. */
export interface RangeEditInitial {
  rangeId?: string | null;
  categoryId?: string | null;
  observableName?: string | null;
  start?: Date | null;
  end?: Date | null;
}

export type RangeEditDialogResult =
  | { action: 'save'; edit: RangeEdit }
  | { action: 'delete'; rangeId: string };
