/**
 * Mode d'affichage « Trait vertical » (catégories ponctuelles).
 *
 * Chaque relevé DATA de la catégorie dessine un trait vertical à sa date, de
 * la couleur de son observable, sur la même cible verticale qu'un
 * arrière-plan : tout le graphe, un groupe (`supportGroupName`) ou une
 * catégorie support (`supportCategoryId`). Calcul pur, sans Pixi : la couche
 * (`VerticalLineLayer`) et les étiquettes (`FriezeLabelOverlay`) le relisent.
 */
import {
  DisplayModeEnum,
  ReadingTypeEnum,
  isCategoryVisible,
  isStateEndObservable,
  resolveGraphColor,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import type { ProtocolItem } from './protocol.utils';
import { getBackgroundZoneForCategory } from './background-zone.utils';
import type { FriezeLabelCandidate } from './frieze-label-layout.utils';
import { isXVisible } from './visible-x-bounds.utils';

/** Épaisseur par défaut d'un trait vertical (px écran à l'étirement 1). */
export const VERTICAL_LINE_DEFAULT_WIDTH = 2;

/** Un trait vertical, en coordonnées monde (repère du plot). */
export interface VerticalLineSegment {
  id: string;
  categoryId: string;
  observableName: string;
  x: number;
  top: number;
  bottom: number;
  color: string;
  /** Épaisseur monde (déjà divisée par l'étirement horizontal). */
  width: number;
  /** `false` si `showLabel` (observable, ou hérité de la catégorie) vaut `false`. */
  showLabel: boolean;
}

type VerticalLineContext = Pick<
  GraphContext,
  | 'readingsPerCategory'
  | 'axisStretch'
  | 'graphRenderOptions'
  | 'getAxisBounds'
  | 'getVisibleXBounds'
  | 'getDateTimePos'
  | 'getYPos'
  | 'getFriezeInfo'
  | 'getGroupTitleTop'
  | 'getObservablePreferences'
  | 'getCategoryById'
  | 'getEffectiveDisplayMode'
>;

/** Catégories visibles dessinées en trait vertical, dans l'ordre du protocole. */
export function isVerticalLineCategory(
  ctx: Pick<GraphContext, 'getEffectiveDisplayMode'>,
  category: ProtocolItem,
): boolean {
  return isCategoryVisible(category) &&
    ctx.getEffectiveDisplayMode(category) === DisplayModeEnum.VerticalLine;
}

function stateEndNames(category: ProtocolItem): Set<string> {
  return new Set(
    (category.children ?? [])
      .filter((child) => isStateEndObservable(child))
      .map((child) => child.name),
  );
}

/**
 * Traits d'une catégorie en trait vertical : un par relevé DATA dont la date
 * tombe dans la plage visible (bornes comprises). Cible sans hauteur
 * (catégorie support introuvable ou sans ligne) : aucun trait.
 */
export function collectCategoryVerticalLines(
  ctx: VerticalLineContext,
  category: ProtocolItem,
  readings: ReadonlyArray<{ type?: string; name?: string | null; dateTime: Date | string }>,
): VerticalLineSegment[] {
  const bounds = ctx.getAxisBounds();
  if (!bounds) return [];
  const fullTop = Math.min(bounds.topRight.y, bounds.bottomLeft.y);
  const fullBottom = Math.max(bounds.topRight.y, bounds.bottomLeft.y);
  const zone = getBackgroundZoneForCategory(ctx, category, fullTop, fullBottom);
  if (!(zone.height > 0)) return [];

  const visibleX = ctx.getVisibleXBounds();
  const excluded = stateEndNames(category);
  const stretchX = ctx.axisStretch.x > 0 ? ctx.axisStretch.x : 1;
  const segments: VerticalLineSegment[] = [];
  let index = 0;
  for (const reading of readings) {
    if (reading.type !== ReadingTypeEnum.DATA) continue;
    index += 1;
    const name = reading.name ?? '';
    if (excluded.has(name)) continue;
    const x = ctx.getDateTimePos(reading.dateTime);
    if (!Number.isFinite(x) || !isXVisible(x, visibleX)) continue;
    const prefs = ctx.getObservablePreferences(category, name);
    segments.push({
      id: `${category.id}:line:${index}`,
      categoryId: category.id,
      observableName: name,
      x,
      top: zone.topY,
      bottom: zone.topY + zone.height,
      color: resolveGraphColor(prefs),
      width: (prefs?.strokeWidth ?? VERTICAL_LINE_DEFAULT_WIDTH) / stretchX,
      showLabel: prefs?.showLabel !== false,
    });
  }
  return segments;
}

/** Tous les traits verticaux de la scène, dans l'ordre du protocole puis du temps. */
export function collectVerticalLines(ctx: VerticalLineContext): VerticalLineSegment[] {
  const segments: VerticalLineSegment[] = [];
  for (const { category, readings } of ctx.readingsPerCategory) {
    if (!isVerticalLineCategory(ctx, category)) continue;
    segments.push(...collectCategoryVerticalLines(ctx, category, readings));
  }
  return segments;
}

/**
 * Étiquettes des traits verticaux (nom de l'observable), pour l'overlay des
 * étiquettes de frise : même option globale (`graphFriezeLabels`), même
 * préférence `showLabel` héritée.
 */
export function collectVerticalLineLabelCandidates(ctx: VerticalLineContext): FriezeLabelCandidate[] {
  return collectVerticalLines(ctx)
    .filter((line) => line.showLabel && line.observableName !== '')
    .map((line) => ({
      id: line.id,
      categoryId: line.categoryId,
      text: line.observableName,
      x1: line.x,
      x2: line.x,
      top: line.top,
      bottom: line.bottom,
      background: '#ffffff',
      kind: 'verticalLine' as const,
    }));
}

/** Événement (relevé d'une catégorie en trait vertical) désigné sur le graphe. */
export interface VerticalLineHit {
  categoryId: string;
  observableName: string;
  timeMs: number;
  readingId: number | null;
  readingTempId: string | null;
}

type HitReading = { id?: number | null; tempId?: string | null; type?: string; name?: string | null; dateTime: Date | string };

function toHit(categoryId: string, reading: HitReading): VerticalLineHit {
  return {
    categoryId,
    observableName: reading.name ?? '',
    timeMs: new Date(reading.dateTime).getTime(),
    readingId: typeof reading.id === 'number' ? reading.id : null,
    readingTempId: reading.tempId ?? null,
  };
}

/**
 * Trait vertical le plus proche d'un point du monde, à `toleranceX` près
 * (unités monde), dans la hauteur de sa cible. `null` sinon.
 */
export function hitTestVerticalLines(
  ctx: VerticalLineContext,
  point: { x: number; y: number },
  toleranceX: number,
): VerticalLineHit | null {
  const bounds = ctx.getAxisBounds();
  if (!bounds || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const fullTop = Math.min(bounds.topRight.y, bounds.bottomLeft.y);
  const fullBottom = Math.max(bounds.topRight.y, bounds.bottomLeft.y);
  const visibleX = ctx.getVisibleXBounds();
  let best: { hit: VerticalLineHit; distance: number } | null = null;
  for (const { category, readings } of ctx.readingsPerCategory) {
    if (!isVerticalLineCategory(ctx, category)) continue;
    const zone = getBackgroundZoneForCategory(ctx, category, fullTop, fullBottom);
    if (!(zone.height > 0) || point.y < zone.topY || point.y > zone.topY + zone.height) continue;
    const excluded = stateEndNames(category);
    for (const reading of readings as ReadonlyArray<HitReading>) {
      if (reading.type !== ReadingTypeEnum.DATA || excluded.has(reading.name ?? '')) continue;
      const x = ctx.getDateTimePos(reading.dateTime);
      if (!Number.isFinite(x) || !isXVisible(x, visibleX)) continue;
      const distance = Math.abs(point.x - x);
      if (distance <= toleranceX && (!best || distance < best.distance)) {
        best = { hit: toHit(category.id, reading), distance };
      }
    }
  }
  return best?.hit ?? null;
}

/**
 * Relevé désigné par l'identifiant d'un trait (`<catégorie>:line:<rang>`,
 * voir `collectCategoryVerticalLines`), `null` s'il n'existe plus.
 */
export function verticalLineReadingById(
  ctx: Pick<GraphContext, 'readingsPerCategory'>,
  lineId: string,
): VerticalLineHit | null {
  const at = lineId.lastIndexOf(':line:');
  if (at < 0) return null;
  const categoryId = lineId.slice(0, at);
  const rank = Number(lineId.slice(at + ':line:'.length));
  const entry = ctx.readingsPerCategory.find((candidate) => candidate.category.id === categoryId);
  if (!entry || !Number.isInteger(rank)) return null;
  let index = 0;
  for (const reading of entry.readings as ReadonlyArray<HitReading>) {
    if (reading.type !== ReadingTypeEnum.DATA) continue;
    index += 1;
    if (index === rank) return toHit(categoryId, reading);
  }
  return null;
}
