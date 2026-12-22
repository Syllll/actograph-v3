import {
  DisplayModeEnum,
  ProtocolItemTypeEnum,
  displayModeHasAxisRow,
  getCategoryGroup,
  isCategoryVisible,
  isStateEndObservable,
} from '@actograph/core';
import type { ProtocolItem } from './protocol.utils';
import type { GraphContext } from '../engine/GraphContext';
import { getYAxisObservableHeight } from '../lib/axis-layout.constants';

/** Lectures du contexte nécessaires au calcul d'une cible verticale. */
export type SupportZoneContext = Pick<
  GraphContext,
  | 'readingsPerCategory'
  | 'graphRenderOptions'
  | 'getYPos'
  | 'getFriezeInfo'
  | 'getCategoryById'
  | 'getEffectiveDisplayMode'
>;

export interface BackgroundZone {
  topY: number;
  height: number;
}

function fullChartZone(fullZoneTopY: number, fullZoneBottomY: number): BackgroundZone {
  return {
    topY: fullZoneTopY,
    height: Math.max(0, fullZoneBottomY - fullZoneTopY),
  };
}

function emptyZone(fullZoneTopY: number): BackgroundZone {
  return {
    topY: fullZoneTopY,
    height: 0,
  };
}

function clampVerticalBand(
  top: number,
  bottom: number,
  fullZoneTopY: number,
  fullZoneBottomY: number,
): BackgroundZone {
  const bandTop = Math.min(top, bottom);
  const bandBottom = Math.max(top, bottom);
  const clampedTop = Math.max(fullZoneTopY, bandTop);
  const clampedBottom = Math.min(fullZoneBottomY, bandBottom);
  return {
    topY: clampedTop,
    height: Math.max(0, clampedBottom - clampedTop),
  };
}

function isResolvedYPos(pos: number): boolean {
  return Number.isFinite(pos) && pos !== -1;
}

function isObservableItem(item: ProtocolItem): boolean {
  if (!item?.name) {
    return false;
  }
  if (!item.type) {
    return true;
  }
  return item.type.toLowerCase() === ProtocolItemTypeEnum.Observable;
}

/** Étendue verticale (haut, bas) d'une catégorie dessinée, `null` sans ligne. */
function getCategoryVerticalExtent(
  ctx: SupportZoneContext,
  category: ProtocolItem,
): { top: number; bottom: number } | null {
  if (!isCategoryVisible(category)) return null;
  const mode = ctx.getEffectiveDisplayMode(category);
  // Arrière-plan et trait vertical : pas de ligne sur l'axe Y.
  if (!displayModeHasAxisRow(mode)) return null;
  if (mode === DisplayModeEnum.Frieze) {
    const friezeInfo = ctx.getFriezeInfo(category.id);
    if (!friezeInfo) return null;
    return {
      top: Math.min(friezeInfo.startY, friezeInfo.endY),
      bottom: Math.max(friezeInfo.startY, friezeInfo.endY),
    };
  }
  const positions = (category.children || [])
    .filter((child) => isObservableItem(child) && !isStateEndObservable(child))
    .map((observable) => ctx.getYPos(category.id, observable.name))
    .filter(isResolvedYPos);
  if (positions.length === 0) return null;
  const rowHalfHeight = getYAxisObservableHeight(ctx.graphRenderOptions.yAxisFontSize) / 2;
  return {
    top: Math.min(...positions) - rowHalfHeight,
    bottom: Math.max(...positions) + rowHalfHeight,
  };
}

/**
 * Bande d'un groupe de catégories : de la première à la dernière catégorie
 * dessinée du groupe, écarts internes compris, titre du groupe exclu.
 * `null` si le groupe n'a plus aucune catégorie dessinée.
 */
function getGroupZone(
  ctx: SupportZoneContext,
  groupName: string,
  excludedCategoryId: string,
  fullZoneTopY: number,
  fullZoneBottomY: number,
): BackgroundZone | null {
  let top = Infinity;
  let bottom = -Infinity;
  for (const { category } of ctx.readingsPerCategory) {
    if (category.id === excludedCategoryId || getCategoryGroup(category) !== groupName) continue;
    const extent = getCategoryVerticalExtent(ctx, category);
    if (!extent) continue;
    top = Math.min(top, extent.top);
    bottom = Math.max(bottom, extent.bottom);
  }
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null;
  return clampVerticalBand(top, bottom, fullZoneTopY, fullZoneBottomY);
}

/** Cible d'un arrière-plan : tout le graphe, un groupe ou une catégorie. */
export type BackgroundTargetKind = 'all' | 'group' | 'category';

/**
 * `supportCategoryId` et `supportGroupName` sont exclusifs à l'écriture (le
 * dernier réglé gagne). Si les deux sont présents (donnée ancienne ou
 * importée), la catégorie, plus précise, l'emporte.
 */
export function getBackgroundTargetKind(category: ProtocolItem): BackgroundTargetKind {
  const prefs = category.graphPreferences;
  if (prefs?.supportCategoryId) return 'category';
  if (typeof prefs?.supportGroupName === 'string' && prefs.supportGroupName.trim()) return 'group';
  return 'all';
}

const TARGET_DRAW_RANK: Record<BackgroundTargetKind, number> = { all: 0, group: 1, category: 2 };

/**
 * Ordre de dessin des arrière-plans, du plus large au plus étroit : tout le
 * graphe, puis les groupes, puis les catégories ; ordre du protocole à
 * égalité (tri stable).
 */
export function sortBackgroundsForDrawing<T extends { category: ProtocolItem }>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) =>
    TARGET_DRAW_RANK[getBackgroundTargetKind(a.category)] -
    TARGET_DRAW_RANK[getBackgroundTargetKind(b.category)]);
}

/**
 * Bande verticale d'un arrière-plan ou d'un trait vertical (même cible).
 * - sans cible : tout le graphe (toutes les autres catégories)
 * - cible groupe (`supportGroupName`) : l'étendue des catégories du groupe ;
 *   groupe disparu ou sans catégorie dessinée : tout le graphe
 * - cible catégorie : uniquement la bande Y de cette catégorie
 * - catégorie cible introuvable / sans ligne (arrière-plan, trait vertical) /
 *   sans ticks : hauteur 0
 *   (jamais de repli silencieux sur tout le graphe)
 */
export function getBackgroundZoneForCategory(
  ctx: SupportZoneContext,
  category: ProtocolItem,
  fullZoneTopY: number,
  fullZoneBottomY: number,
): BackgroundZone {
  const targetKind = getBackgroundTargetKind(category);
  if (targetKind === 'all') {
    return fullChartZone(fullZoneTopY, fullZoneBottomY);
  }
  if (targetKind === 'group') {
    const groupName = String(category.graphPreferences?.supportGroupName).trim();
    return getGroupZone(ctx, groupName, category.id, fullZoneTopY, fullZoneBottomY)
      ?? fullChartZone(fullZoneTopY, fullZoneBottomY);
  }
  const supportCategoryId = category.graphPreferences?.supportCategoryId as string;

  const supportCategory = ctx.getCategoryById(supportCategoryId);
  if (!supportCategory) {
    return emptyZone(fullZoneTopY);
  }

  const supportMode = ctx.getEffectiveDisplayMode(supportCategory);
  if (!displayModeHasAxisRow(supportMode)) {
    return emptyZone(fullZoneTopY);
  }

  if (supportMode === DisplayModeEnum.Frieze) {
    const friezeInfo = ctx.getFriezeInfo(supportCategory.id);
    if (!friezeInfo) {
      return emptyZone(fullZoneTopY);
    }
    return clampVerticalBand(
      friezeInfo.startY,
      friezeInfo.endY,
      fullZoneTopY,
      fullZoneBottomY,
    );
  }

  const supportYPositions = (supportCategory.children || [])
    .filter(isObservableItem)
    .map((observable) => ctx.getYPos(supportCategory.id, observable.name))
    .filter(isResolvedYPos);

  if (supportYPositions.length === 0) {
    return emptyZone(fullZoneTopY);
  }

  const rowHalfHeight = getYAxisObservableHeight(ctx.graphRenderOptions.yAxisFontSize) / 2;
  return clampVerticalBand(
    Math.min(...supportYPositions) - rowHalfHeight,
    Math.max(...supportYPositions) + rowHalfHeight,
    fullZoneTopY,
    fullZoneBottomY,
  );
}
