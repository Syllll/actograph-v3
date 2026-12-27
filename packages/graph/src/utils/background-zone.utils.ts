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
import { Y_AXIS_LAYOUT, getYAxisObservableHeight } from '../lib/axis-layout.constants';

/** Lectures du contexte nécessaires au calcul d'une cible verticale. */
export type SupportZoneContext = Pick<
  GraphContext,
  | 'readingsPerCategory'
  | 'graphRenderOptions'
  | 'getYPos'
  | 'getFriezeInfo'
  | 'getCategoryById'
  | 'getEffectiveDisplayMode'
  | 'getGroupTitleTop'
>;

export interface BackgroundZone {
  topY: number;
  height: number;
}

/**
 * Débord d'un arrière-plan au-dessus et au-dessous d'une frise (unités monde).
 * Une frise pleine est opaque et dessinée devant : une zone calée sur son seul
 * bandeau ne se voit pas. La moitié du plus petit écart entre deux catégories
 * suffit pour dépasser sans toucher la frise ou le trait voisin.
 */
const FRIEZE_OVERHANG = Y_AXIS_LAYOUT.CATEGORY_SPACING / 2;

export interface BackgroundZoneOptions {
  /**
   * Zone élargie aux abords de la cible : bandeau de titre du groupe et débord
   * autour des frises. Pour ce qui est dessiné derrière les frises.
   */
  surround?: boolean;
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
  surround: boolean,
): { top: number; bottom: number } | null {
  if (!isCategoryVisible(category)) return null;
  const mode = ctx.getEffectiveDisplayMode(category);
  // Arrière-plan et trait vertical : pas de ligne sur l'axe Y.
  if (!displayModeHasAxisRow(mode)) return null;
  if (mode === DisplayModeEnum.Frieze) {
    const friezeInfo = ctx.getFriezeInfo(category.id);
    if (!friezeInfo) return null;
    const overhang = surround ? FRIEZE_OVERHANG : 0;
    return {
      top: Math.min(friezeInfo.startY, friezeInfo.endY) - overhang,
      bottom: Math.max(friezeInfo.startY, friezeInfo.endY) + overhang,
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
 * dessinée du groupe, écarts internes compris, titre du groupe exclu sauf si
 * `surround`. `null` si le groupe n'a plus aucune catégorie dessinée.
 */
function getGroupZone(
  ctx: SupportZoneContext,
  groupName: string,
  excludedCategoryId: string,
  fullZoneTopY: number,
  fullZoneBottomY: number,
  surround: boolean,
): BackgroundZone | null {
  let top = Infinity;
  let bottom = -Infinity;
  for (const { category } of ctx.readingsPerCategory) {
    if (category.id === excludedCategoryId || getCategoryGroup(category) !== groupName) continue;
    const extent = getCategoryVerticalExtent(ctx, category, surround);
    if (!extent) continue;
    top = Math.min(top, extent.top);
    bottom = Math.max(bottom, extent.bottom);
  }
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null;
  const titleTop = surround ? ctx.getGroupTitleTop(groupName) : null;
  if (titleTop !== null) top = Math.min(top, titleTop);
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
 *
 * `surround` : zone élargie aux abords de la cible. L'arrière-plan le demande,
 * sinon une frise seule le cache ; le trait vertical, dessiné devant, non.
 */
export function getBackgroundZoneForCategory(
  ctx: SupportZoneContext,
  category: ProtocolItem,
  fullZoneTopY: number,
  fullZoneBottomY: number,
  { surround = false }: BackgroundZoneOptions = {},
): BackgroundZone {
  const targetKind = getBackgroundTargetKind(category);
  if (targetKind === 'all') {
    return fullChartZone(fullZoneTopY, fullZoneBottomY);
  }
  if (targetKind === 'group') {
    const groupName = String(category.graphPreferences?.supportGroupName).trim();
    return getGroupZone(ctx, groupName, category.id, fullZoneTopY, fullZoneBottomY, surround)
      ?? fullChartZone(fullZoneTopY, fullZoneBottomY);
  }

  const supportCategory = ctx.getCategoryById(category.graphPreferences?.supportCategoryId as string);
  const extent = supportCategory
    ? getCategoryVerticalExtent(ctx, supportCategory, surround)
    : null;
  return extent
    ? clampVerticalBand(extent.top, extent.bottom, fullZoneTopY, fullZoneBottomY)
    : emptyZone(fullZoneTopY);
}
