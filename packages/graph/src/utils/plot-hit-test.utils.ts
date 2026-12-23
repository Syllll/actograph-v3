/**
 * Test de position sur le tracé : quelle catégorie, quel instant et quel état
 * se trouvent sous un point du monde (repère du plot).
 *
 * Fonction pure, sans Pixi : elle lit seulement le contexte partagé des
 * couches (positions Y, frises, abscisses, plage visible). Elle suit les mêmes
 * règles que le dessin :
 * - frise : le point doit être dans le bandeau de la catégorie ;
 * - mode normal : le point doit être sur la ligne d'un observable, à une
 *   demi-hauteur de ligne près, et l'état doit être celui de cet observable ;
 * - arrière-plan : jamais cliquable (la zone appartient aux autres lignes) ;
 * - plage visible active : rien au-delà de ses bornes ;
 * - fin explicite : un état se termine à son relevé de fin, l'intervalle qui
 *   suit est vide.
 */
import {
  DisplayModeEnum,
  displayModeHasAxisRow,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  isCategoryVisible,
  isStateEndObservable,
  normalizeProtocolItemAction,
  type IProtocolItem,
  type IReading,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import { getYAxisObservableHeight } from '../lib/axis-layout.constants';
import {
  getStateEndObservableName,
  isStateEndReading,
  iterContinuousDataPairs,
} from './continuous-segments.utils';
import { clipXSpan } from './visible-x-bounds.utils';

/** État (segment dessiné) sous le pointeur. */
export interface PlotHitRange {
  observableName: string;
  /** Identifiant du relevé de début (`id`, sinon `tempId`). */
  startReadingId: number | null;
  startReadingTempId: string | null;
  startMs: number;
  /** Instant du relevé qui termine le segment dessiné. */
  endMs: number;
  /** Ce qui termine le segment : état suivant, fin explicite ou STOP. */
  endKind: 'next' | 'explicit' | 'stop';
}

/** Résultat d'un test de position sur le tracé. */
export interface PlotHit {
  categoryId: string;
  /** Catégorie continue (seules celles-ci ont des états). */
  continuous: boolean;
  /** Ligne d'observable sous le point (mode normal), `null` dans une frise. */
  observableName: string | null;
  /** Instant correspondant à l'abscisse du point. */
  timeMs: number;
  /** État sous le point, `null` sur une zone vide de la ligne. */
  range: PlotHitRange | null;
}

/** Position d'un clic sur le tracé, en coordonnées client du navigateur. */
export interface PlotClickPointer {
  clientX: number;
  clientY: number;
}

export type PlotHitContext = Pick<
  GraphContext,
  | 'readingsPerCategory'
  | 'graphRenderOptions'
  | 'getYPos'
  | 'getDateTimePos'
  | 'getAxisBounds'
  | 'getVisibleXBounds'
  | 'getFriezeInfo'
  | 'getEffectiveDisplayMode'
> & {
  /** Inverse de `getDateTimePos`. */
  getDateTimeFromPos: (x: number) => Date;
};

interface RowHit {
  category: IProtocolItem;
  readings: readonly IReading[];
  observableName: string | null;
}

function isObservableChild(child: IProtocolItem): boolean {
  if (!child?.name || isStateEndObservable(child)) return false;
  return !child.type || child.type.toLowerCase() === ProtocolItemTypeEnum.Observable;
}

function findRow(ctx: PlotHitContext, y: number): RowHit | null {
  const halfRow = getYAxisObservableHeight(ctx.graphRenderOptions.yAxisFontSize) / 2;
  let best: (RowHit & { distance: number }) | null = null;

  for (const entry of ctx.readingsPerCategory) {
    const category = entry.category;
    if (!isCategoryVisible(category)) continue;
    const mode = ctx.getEffectiveDisplayMode(category);
    // Arrière-plan et trait vertical : pas de ligne sur l'axe Y.
    if (!displayModeHasAxisRow(mode)) continue;

    if (mode === DisplayModeEnum.Frieze) {
      const frieze = ctx.getFriezeInfo(category.id);
      if (!frieze) continue;
      const top = Math.min(frieze.startY, frieze.endY);
      const bottom = Math.max(frieze.startY, frieze.endY);
      if (y >= top && y <= bottom) {
        // Les bandeaux ne se chevauchent pas : premier trouvé, distance nulle.
        return { category, readings: entry.readings, observableName: null };
      }
      continue;
    }

    for (const child of category.children ?? []) {
      if (!isObservableChild(child)) continue;
      const rowY = ctx.getYPos(category.id, child.name);
      if (!Number.isFinite(rowY) || rowY < 0) continue;
      const distance = Math.abs(y - rowY);
      if (distance <= halfRow && (!best || distance < best.distance)) {
        best = { category, readings: entry.readings, observableName: child.name, distance };
      }
    }
  }

  return best
    ? { category: best.category, readings: best.readings, observableName: best.observableName }
    : null;
}

function readingTimeMs(reading: IReading): number {
  return new Date(reading.dateTime).getTime();
}

function findRange(
  ctx: PlotHitContext,
  row: RowHit,
  x: number,
): PlotHitRange | null {
  const endObservableName = getStateEndObservableName(row.category);
  const visibleX = ctx.getVisibleXBounds();
  let found: PlotHitRange | null = null;

  for (const { from, to } of iterContinuousDataPairs(row.readings, { endObservableName })) {
    if (row.observableName !== null && from.name !== row.observableName) continue;
    const startX = ctx.getDateTimePos(from.dateTime);
    const endX = ctx.getDateTimePos(to.dateTime);
    if (!Number.isFinite(startX) || !Number.isFinite(endX) || endX - startX <= 0) continue;
    const span = clipXSpan(startX, endX, visibleX);
    if (!span || x < span.x1 || x > span.x2) continue;
    // À la jonction de deux états, le suivant l'emporte (dernier trouvé).
    found = {
      observableName: from.name ?? '',
      startReadingId: typeof from.id === 'number' ? from.id : null,
      startReadingTempId: from.tempId ?? null,
      startMs: readingTimeMs(from),
      endMs: readingTimeMs(to),
      endKind: isStateEndReading(to, endObservableName)
        ? 'explicit'
        : to.type === ReadingTypeEnum.STOP ? 'stop' : 'next',
    };
  }
  return found;
}

/**
 * Catégorie, instant et état sous un point du monde, ou `null` hors du tracé
 * (hors axes, au-delà de la plage visible, entre deux lignes, arrière-plan).
 */
export function hitTestPlot(ctx: PlotHitContext, point: { x: number; y: number }): PlotHit | null {
  const bounds = ctx.getAxisBounds();
  if (!bounds || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const left = Math.min(bounds.bottomLeft.x, bounds.topRight.x);
  const right = Math.max(bounds.bottomLeft.x, bounds.topRight.x);
  const top = Math.min(bounds.bottomLeft.y, bounds.topRight.y);
  const bottom = Math.max(bounds.bottomLeft.y, bounds.topRight.y);
  if (point.x < left || point.x > right || point.y < top || point.y > bottom) return null;

  const visibleX = ctx.getVisibleXBounds();
  if (visibleX && (point.x < visibleX.left || point.x > visibleX.right)) return null;

  const row = findRow(ctx, point.y);
  if (!row) return null;

  const time = ctx.getDateTimeFromPos(point.x);
  const timeMs = time instanceof Date ? time.getTime() : NaN;
  if (!Number.isFinite(timeMs)) return null;

  const continuous =
    normalizeProtocolItemAction(row.category.action) !== ProtocolItemActionEnum.Discrete;
  return {
    categoryId: row.category.id,
    continuous,
    observableName: row.observableName,
    timeMs,
    range: continuous ? findRange(ctx, row, point.x) : null,
  };
}
