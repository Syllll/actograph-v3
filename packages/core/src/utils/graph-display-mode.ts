import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
} from '../enums';
import type { IGraphPreferences } from '../types/protocol.types';
import { normalizeProtocolItemAction } from './graph-preferences';

/** Forme minimale d'une catégorie pour les règles de mode graphique. */
export interface GraphDisplayCategory {
  id: string;
  type?: string | null;
  action?: string | null;
  graphPreferences?: IGraphPreferences | null;
}

export function isValidDisplayMode(mode: unknown): mode is DisplayModeEnum {
  return (
    mode === DisplayModeEnum.Normal ||
    mode === DisplayModeEnum.Background ||
    mode === DisplayModeEnum.Frieze ||
    mode === DisplayModeEnum.VerticalLine
  );
}

/**
 * Mode d'affichage effectif d'une catégorie.
 * - catégorie discrète (événement) : Normal ou Trait vertical ; un mode
 *   arrière-plan / frise stocké retombe en Normal ;
 * - catégorie continue : Normal, Arrière-plan ou Frise ; Trait vertical
 *   stocké retombe en Normal.
 */
export function getEffectiveDisplayMode(
  category: Pick<GraphDisplayCategory, 'action' | 'graphPreferences'>,
): DisplayModeEnum {
  const mode = category.graphPreferences?.displayMode;
  if (normalizeProtocolItemAction(category.action) === ProtocolItemActionEnum.Discrete) {
    return mode === DisplayModeEnum.VerticalLine ? mode : DisplayModeEnum.Normal;
  }
  if (mode === DisplayModeEnum.VerticalLine) {
    return DisplayModeEnum.Normal;
  }
  return isValidDisplayMode(mode) ? mode : DisplayModeEnum.Normal;
}

/**
 * Le mode dessine-t-il des lignes sur l'axe Y ? Non pour l'arrière-plan et le
 * trait vertical, dessinés sur une cible verticale (tout le graphe, un groupe
 * ou une catégorie) sans ligne propre.
 */
export function displayModeHasAxisRow(mode: DisplayModeEnum): boolean {
  return mode !== DisplayModeEnum.Background && mode !== DisplayModeEnum.VerticalLine;
}

/**
 * Le mode utilise-t-il une cible verticale (`supportCategoryId` ou
 * `supportGroupName`) ? Oui pour l'arrière-plan et le trait vertical.
 */
export function displayModeUsesSupportTarget(mode: DisplayModeEnum): boolean {
  return mode === DisplayModeEnum.Background || mode === DisplayModeEnum.VerticalLine;
}

export function isGraphCategoryType(type: string | null | undefined): boolean {
  if (type == null || type === '') {
    return true;
  }
  return type.toLowerCase() === ProtocolItemTypeEnum.Category;
}

/**
 * Cible possible d'un arrière-plan ou d'un trait vertical : continu, événement
 * ou frise, sauf la catégorie source et celles sans ligne sur l'axe Y
 * (arrière-plan, trait vertical).
 */
export function isEligibleBackgroundSupportCategory(
  sourceCategoryId: string,
  candidate: GraphDisplayCategory,
): boolean {
  if (!candidate?.id || candidate.id === sourceCategoryId) {
    return false;
  }
  if (!isGraphCategoryType(candidate.type)) {
    return false;
  }
  return displayModeHasAxisRow(getEffectiveDisplayMode(candidate));
}

export function listEligibleBackgroundSupportCategories<T extends GraphDisplayCategory>(
  sourceCategoryId: string,
  categories: readonly T[],
): T[] {
  return categories.filter((category) =>
    isEligibleBackgroundSupportCategory(sourceCategoryId, category),
  );
}

export function resolveSupportCategoryId(
  sourceCategoryId: string,
  supportCategoryId: string | null | undefined,
  categories: readonly GraphDisplayCategory[],
): string | null {
  if (!supportCategoryId) {
    return null;
  }

  const support = categories.find((category) => category.id === supportCategoryId);
  if (!support) {
    return null;
  }

  return isEligibleBackgroundSupportCategory(sourceCategoryId, support)
    ? supportCategoryId
    : null;
}
