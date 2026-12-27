/**
 * Couleurs des arrière-plans et lisibilité des tracés posés dessus.
 *
 * Un arrière-plan prend exactement la couleur choisie pour l'observable. Un
 * trait ou un point d'une couleur proche s'y perdrait (trait noir sur fond
 * noir) : il reçoit un liseré, seulement là où il croise un tel fond.
 * Calcul pur, sans Pixi.
 */
import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  ProtocolItemActionEnum,
  isCategoryVisible,
  normalizeProtocolItemAction,
  resolveGraphColor,
} from '@actograph/core';
import type { CategoryReadingsEntry, GraphContext } from '../engine/GraphContext';
import { getBackgroundZoneForCategory, sortBackgroundsForDrawing, type BackgroundZone } from './background-zone.utils';
import { getStateEndObservableName, iterContinuousDataPairs } from './continuous-segments.utils';
import { blend, contrastRatio, contrastingInk, parseHexColor, type Rgb } from './color-contrast.utils';
import { clipXSpan } from './visible-x-bounds.utils';

/** Un état d'une catégorie continue, en abscisses monde. */
export interface StateSpan {
  x1: number;
  x2: number;
  color: string;
  pattern: BackgroundPatternEnum;
}

/** Une partie d'arrière-plan et son opacité. */
export interface BackgroundSpan extends StateSpan {
  alpha: number;
}

/** Une catégorie en arrière-plan : sa bande et ce qui s'y dessine, dans l'ordre du temps. */
export interface BackgroundBand {
  entry: CategoryReadingsEntry;
  zone: BackgroundZone;
  spans: BackgroundSpan[];
}

/** Contraste minimal (rapport WCAG) sous lequel un tracé reçoit un liseré. */
const MIN_CONTRAST = 2;
/** Débord du liseré de chaque côté du tracé (px à l'étirement 1). */
export const HALO_OVERHANG = 1.5;
const SHEET: Rgb = [255, 255, 255];

/** États d'une catégorie continue, bornés à la plage visible. */
export function getStateSpans(ctx: GraphContext, { category, readings }: CategoryReadingsEntry): StateSpan[] {
  if (normalizeProtocolItemAction(category.action) === ProtocolItemActionEnum.Discrete) return [];
  const visibleX = ctx.getVisibleXBounds();
  const spans: StateSpan[] = [];
  const endObservableName = getStateEndObservableName(category);
  for (const { from, to } of iterContinuousDataPairs(readings, { endObservableName })) {
    const rawX1 = ctx.getDateTimePos(from.dateTime);
    const rawX2 = ctx.getDateTimePos(to.dateTime);
    if (!(rawX2 > rawX1)) continue;
    const span = clipXSpan(rawX1, rawX2, visibleX);
    if (!span || span.x2 <= span.x1) continue;
    const prefs = ctx.getObservablePreferences(category, from.name || '');
    spans.push({
      ...span,
      color: resolveGraphColor(prefs),
      pattern: prefs?.backgroundPattern ??
        category.graphPreferences?.backgroundPattern ??
        BackgroundPatternEnum.Solid,
    });
  }
  return spans;
}

/**
 * Arrière-plans visibles, dans l'ordre de dessin (du plus large au plus étroit).
 *
 * Seul sur sa bande, un arrière-plan est opaque. Là où plusieurs occupent la
 * même bande au même moment, ils se partagent l'opacité à parts égales (1,
 * 1/2, 1/3… dans l'ordre de dessin) : le dernier ne cache pas les autres.
 * Une bande peut être de hauteur nulle (cible sans ligne). Une catégorie en
 * erreur est signalée à `onError` et n'empêche pas les autres.
 */
export function getBackgroundBands(
  ctx: GraphContext,
  onError?: (entry: CategoryReadingsEntry, error: unknown) => void,
): BackgroundBand[] {
  const bounds = ctx.getAxisBounds();
  if (!bounds) return [];
  const entries = sortBackgroundsForDrawing(ctx.readingsPerCategory.filter(({ category }) =>
    isCategoryVisible(category) &&
    ctx.getEffectiveDisplayMode(category) === DisplayModeEnum.Background));
  const bands: BackgroundBand[] = [];
  for (const entry of entries) {
    try {
      const zone = getBackgroundZoneForCategory(
        ctx, entry.category, bounds.topRight.y, bounds.bottomLeft.y, { surround: true },
      );
      const below = bands.filter((band) => band.zone.topY === zone.topY && band.zone.height === zone.height);
      bands.push({ entry, zone, spans: shareOpacity(getStateSpans(ctx, entry), below) });
    } catch (error) {
      onError?.(entry, error);
    }
  }
  return bands;
}

function shareOpacity(spans: readonly StateSpan[], below: readonly BackgroundBand[]): BackgroundSpan[] {
  if (below.length === 0) return spans.map((span) => ({ ...span, alpha: 1 }));
  return spans.flatMap((span) => {
    const parts: BackgroundSpan[] = [];
    for (const [x1, x2] of cut(span.x1, span.x2, below)) {
      const middle = (x1 + x2) / 2;
      const alpha = 1 / (1 + below.filter((band) => spanAt(band.spans, middle)).length);
      const last = parts[parts.length - 1];
      if (last?.alpha === alpha) last.x2 = x2;
      else parts.push({ ...span, x1, x2, alpha });
    }
    return parts;
  });
}

/** Découpe [x1, x2] aux changements d'état des bandes données. */
function cut(x1: number, x2: number, bands: readonly BackgroundBand[]): Array<[number, number]> {
  const limits = new Set([x1, x2]);
  for (const { spans } of bands) {
    for (let i = firstEndingAfter(spans, x1); i < spans.length && spans[i]!.x1 < x2; i++) {
      for (const x of [spans[i]!.x1, spans[i]!.x2]) if (x > x1 && x < x2) limits.add(x);
    }
  }
  const sorted = [...limits].sort((a, b) => a - b);
  return sorted.slice(1).map((end, index) => [sorted[index]!, end]);
}

/** Morceaux de tracés à souligner d'un liseré, le temps d'un dessin. */
export class BackgroundContrast {
  private readonly bands: BackgroundBand[];
  private readonly lacking = new Map<string, boolean>();

  constructor(ctx: GraphContext) {
    // Un motif laisse voir la feuille : il ne masque pas un tracé.
    this.bands = getBackgroundBands(ctx)
      .map((band) => ({
        ...band,
        spans: band.spans.filter((span) => span.pattern === BackgroundPatternEnum.Solid),
      }))
      .filter((band) => band.zone.height > 0 && band.spans.length > 0);
  }

  /** Couleur du liseré d'un tracé : noir ou blanc, à l'opposé du tracé. */
  haloColor(color: string): string {
    return contrastingInk(color);
  }

  /** Vrai si un point de cette couleur se perd dans le fond. */
  at(color: string, x: number, y: number): boolean {
    return this.isLost(color, this.bandsAt(y), x);
  }

  /** Parties [x1, x2] d'un trait horizontal qui se perdent dans un fond. */
  alongX(color: string, y: number, x1: number, x2: number): Array<[number, number]> {
    const bands = this.bandsAt(y);
    if (bands.length === 0) return [];
    return joinParts(cut(Math.min(x1, x2), Math.max(x1, x2), bands).filter(([from, to]) => {
      const middle = (from + to) / 2;
      return this.isLost(color, bands, middle);
    }));
  }

  /** Parties [haut, bas] d'un trait vertical qui se perdent dans un fond. */
  alongY(color: string, x: number, y1: number, y2: number): Array<[number, number]> {
    if (this.bands.length === 0) return [];
    const top = Math.min(y1, y2);
    const bottom = Math.max(y1, y2);
    const limits = new Set([top, bottom]);
    for (const { zone } of this.bands) {
      for (const y of [zone.topY, zone.topY + zone.height]) if (y > top && y < bottom) limits.add(y);
    }
    const sorted = [...limits].sort((a, b) => a - b);
    return joinParts(sorted.slice(1)
      .map((end, index): [number, number] => [sorted[index]!, end])
      .filter(([from, to]) => this.at(color, x, (from + to) / 2)));
  }

  private bandsAt(y: number): BackgroundBand[] {
    return this.bands.filter(({ zone }) => y >= zone.topY && y <= zone.topY + zone.height);
  }

  /** À un changement d'état exactement, le tracé touche les deux fonds : l'un suffit. */
  private isLost(color: string, bands: readonly BackgroundBand[], x: number): boolean {
    return this.isLostOn(color, bands.map(({ spans }) => spanAt(spans, x, 'before'))) ||
      this.isLostOn(color, bands.map(({ spans }) => spanAt(spans, x, 'after')));
  }

  /** Compare le tracé à la couleur réellement vue : les fonds superposés se mélangent. */
  private isLostOn(color: string, layers: ReadonlyArray<BackgroundSpan | undefined>): boolean {
    const drawn = layers.filter((span): span is BackgroundSpan => span !== undefined);
    if (drawn.length === 0) return false;
    const key = [color, ...drawn.map((span) => `${span.color}:${span.alpha}`)].join('|');
    let lost = this.lacking.get(key);
    if (lost === undefined) {
      const ink = parseHexColor(color);
      const seen = drawn.reduce<Rgb | null>((under, span) => {
        const over = parseHexColor(span.color);
        return under && over && blend(under, over, span.alpha);
      }, SHEET);
      lost = ink !== null && seen !== null && contrastRatio(ink, seen) < MIN_CONTRAST;
      this.lacking.set(key, lost);
    }
    return lost;
  }
}

function joinParts(parts: ReadonlyArray<[number, number]>): Array<[number, number]> {
  const joined: Array<[number, number]> = [];
  for (const [from, to] of parts) {
    const last = joined[joined.length - 1];
    if (last && last[1] === from) last[1] = to;
    else joined.push([from, to]);
  }
  return joined;
}

/** État présent en `x` ; à une limite exacte, celui d'avant ou d'après. */
function spanAt<T extends StateSpan>(spans: readonly T[], x: number, side: 'before' | 'after' = 'after'): T | undefined {
  for (let i = firstEndingAfter(spans, x); i < spans.length && spans[i]!.x1 <= x; i++) {
    const { x1, x2 } = spans[i]!;
    if (side === 'before' ? x1 < x : x2 > x) return spans[i];
  }
  return undefined;
}

/** Rang du premier état qui finit à `x` ou après (recherche dichotomique). */
function firstEndingAfter(spans: readonly StateSpan[], x: number): number {
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (spans[middle]!.x2 < x) low = middle + 1;
    else high = middle;
  }
  return low;
}
