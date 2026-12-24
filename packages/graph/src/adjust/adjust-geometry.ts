/**
 * Géométrie de l'outil Ajuster : où se trouvent les cibles à l'écran, lesquelles
 * se saisissent, et ce qui est sous un point. Module pur, sans Pixi.
 */
import { DisplayModeEnum, type AdjustMark, type AdjustSegment } from '@actograph/core';
import { findCrowdedTargets } from '../interaction/grab-zones';
import type { AdjustTargets, GraphToolHost, ScreenRect } from '../interaction/types';

export const HANDLE_WIDTH_PX = 10;
export const HANDLE_HEIGHT_PX = 26;
export const EVENT_RING_RADIUS_PX = 10;
/** Tolérance d'arrondi aux bords de la zone du tracé. */
const EDGE_PX = 0.5;

export type AdjustGeometryHost = Pick<GraphToolHost, 'getPlotArea' | 'timeToX' | 'getRowAnchor'>;

/** Une marque à l'écran. */
export interface PlacedMark {
  mark: AdjustMark;
  x: number;
  y: number;
  /** Poignée (changement, fin, trait vertical) ou cercle (événement). */
  shape: 'handle' | 'event';
}

/** Le corps d'un segment à l'écran, coupé à la zone du tracé. */
export interface PlacedSegment {
  segment: AdjustSegment;
  left: number;
  right: number;
  /** Ordonnée du trait, ou milieu du bandeau. */
  y: number;
  /** Étendue verticale du bandeau d'une frise, `null` en traits. */
  band: { top: number; bottom: number } | null;
  /** Se saisit par son corps. */
  offered: boolean;
}

export interface AdjustScene {
  marks: PlacedMark[];
  /** Cibles trop rapprochées : ni l'une ni l'autre ne se saisit. */
  disabled: ReadonlySet<string>;
  segments: PlacedSegment[];
}

export type AdjustHit =
  | { kind: 'mark' | 'dense'; placed: PlacedMark }
  | { kind: 'segment'; placed: PlacedSegment };

const EMPTY_SCENE: AdjustScene = { marks: [], disabled: new Set(), segments: [] };

const isShownAt = (x: number | null, area: ScreenRect): x is number =>
  x !== null && x >= area.left - EDGE_PX && x <= area.right + EDGE_PX;

/** Vrai si le relevé peut changer d'instant. */
export function isMarkMovable(mark: AdjustMark): boolean {
  return mark.minMs < mark.maxMs;
}

/**
 * Place une marque, `null` si elle n'est pas affichée ou hors de `area` :
 * - traits : sur le trait vertical du changement, à mi-hauteur entre l'état
 *   précédent et le nouveau ; sans état précédent, sur la ligne de l'observable ;
 * - frise : sur la limite des deux blocs, au milieu du bandeau ;
 * - trait vertical : en haut du trait ;
 * - arrière-plan : pas de cible.
 */
export function placeMark(mark: AdjustMark, host: AdjustGeometryHost, area: ScreenRect): PlacedMark | null {
  const x = host.timeToX(mark.atMs);
  if (!isShownAt(x, area)) return null;
  const anchor = host.getRowAnchor(mark.categoryId, mark.observableName);
  if (!anchor || anchor.displayMode === DisplayModeEnum.Background) return null;

  let y = anchor.y;
  if (anchor.displayMode === DisplayModeEnum.VerticalLine) {
    y = Math.max(anchor.y, area.top) + HANDLE_HEIGHT_PX / 2;
  } else if (anchor.displayMode === DisplayModeEnum.Normal && mark.previousObservableName) {
    const previous = host.getRowAnchor(mark.categoryId, mark.previousObservableName);
    if (previous) y = (previous.y + anchor.y) / 2;
  }
  if (!(y >= area.top - EDGE_PX && y <= area.bottom + EDGE_PX)) return null;
  const shape = mark.kind === 'event' && anchor.displayMode !== DisplayModeEnum.VerticalLine
    ? 'event' : 'handle';
  return { mark, x, y, shape };
}

const instantKey = (categoryId: string, ms: number): string => `${ms}|${categoryId}`;

/**
 * Marques visibles. Une fin au même instant qu'un changement de sa catégorie
 * s'efface devant lui. Le tri par instant vient d'abord : hors de la période
 * affichée, une marque ne coûte qu'une conversion.
 */
function placeMarks(marks: readonly AdjustMark[], host: AdjustGeometryHost, area: ScreenRect): PlacedMark[] {
  const shown = marks.filter((mark) => isShownAt(host.timeToX(mark.atMs), area));
  const changes = new Set<string>();
  for (const mark of shown) {
    if (mark.kind === 'change') changes.add(instantKey(mark.categoryId, mark.atMs));
  }
  const placed: PlacedMark[] = [];
  for (const mark of shown) {
    if (mark.kind === 'end' && changes.has(instantKey(mark.categoryId, mark.atMs))) continue;
    const place = placeMark(mark, host, area);
    if (place) placed.push(place);
  }
  return placed;
}

/** Étendue horizontale entre deux instants, coupée à la zone du tracé ; `null` si rien n'est visible. */
export function visibleSpan(
  startMs: number,
  endMs: number,
  host: Pick<GraphToolHost, 'timeToX'>,
  area: ScreenRect,
): { left: number; right: number; startX: number; endX: number } | null {
  const startX = host.timeToX(startMs);
  const endX = host.timeToX(endMs);
  if (startX === null || endX === null) return null;
  const left = Math.max(startX, area.left);
  const right = Math.min(endX, area.right);
  return right > left ? { left, right, startX, endX } : null;
}

function placeSegment(
  segment: AdjustSegment,
  host: AdjustGeometryHost,
  area: ScreenRect,
  context: { radius: number; minFreeWidth: number; openEndMs: number | null; handles: ReadonlySet<string> },
): PlacedSegment | null {
  const endMs = segment.endMs ?? context.openEndMs;
  const span = endMs === null ? null : visibleSpan(segment.startMs, endMs, host, area);
  if (endMs === null || !span) return null;
  const anchor = host.getRowAnchor(segment.categoryId, segment.observableName);
  if (!anchor) return null;
  const frieze = anchor.displayMode === DisplayModeEnum.Frieze;
  if (!frieze && anchor.displayMode !== DisplayModeEnum.Normal) return null;
  const top = frieze ? anchor.top : anchor.y;
  const bottom = frieze ? anchor.bottom : anchor.y;
  if (bottom < area.top || top > area.bottom) return null;

  const reserved = (ms: number) =>
    context.handles.has(instantKey(segment.categoryId, ms)) ? context.radius : 0;
  const freeLeft = Math.max(span.startX + reserved(segment.startMs), area.left);
  const freeRight = Math.min(span.endX - reserved(endMs), area.right);
  const movable = segment.minDeltaMs !== 0 || segment.maxDeltaMs !== 0;
  return {
    segment,
    left: span.left,
    right: span.right,
    y: anchor.y,
    band: frieze ? { top, bottom } : null,
    offered: movable && freeRight - freeLeft > context.minFreeWidth,
  };
}

/** Toutes les cibles à l'écran pour un rayon de saisie donné. */
export function buildAdjustScene(
  targets: AdjustTargets | null,
  host: AdjustGeometryHost,
  options: { radius: number; minFreeWidth: number; openEndMs: number | null },
): AdjustScene {
  const area = targets && host.getPlotArea();
  if (!targets || !area) return EMPTY_SCENE;

  const marks = placeMarks(targets.marks, host, area);
  const disabled = findCrowdedTargets(
    marks.map(({ mark, x, y, shape }) => ({
      id: mark.id, x, y, halfHeight: shape === 'handle' ? HANDLE_HEIGHT_PX / 2 : EVENT_RING_RADIUS_PX,
    })),
    options.radius,
  );
  const handles = new Set(marks.map(({ mark }) => instantKey(mark.categoryId, mark.atMs)));
  const segments: PlacedSegment[] = [];
  for (const segment of targets.segments) {
    const placed = placeSegment(segment, host, area, { ...options, handles });
    if (placed) segments.push(placed);
  }
  return { marks, disabled, segments };
}

function nearestMark(scene: AdjustScene, disabled: boolean, x: number, y: number, radius: number): PlacedMark | null {
  let best: PlacedMark | null = null;
  let bestDistance = Infinity;
  for (const placed of scene.marks) {
    if (scene.disabled.has(placed.mark.id) !== disabled) continue;
    const halfHeight = placed.shape === 'handle' ? HANDLE_HEIGHT_PX / 2 : EVENT_RING_RADIUS_PX;
    const dx = Math.abs(x - placed.x);
    const dy = Math.abs(y - placed.y);
    if (dx > radius || dy > Math.max(radius, halfHeight)) continue;
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) {
      best = placed;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Cible sous un point : marque offerte, marque désactivée, puis corps d'un
 * segment (offert ou non). `row` est la ligne d'observable sous le point, s'il
 * y en a une : un trait voisin, même à portée, ne l'emporte pas sur elle.
 */
export function hitAdjustScene(
  scene: AdjustScene,
  x: number,
  y: number,
  radius: number,
  row: { categoryId: string; observableName: string | null } | null,
): AdjustHit | null {
  const mark = nearestMark(scene, false, x, y, radius);
  if (mark) return { kind: 'mark', placed: mark };
  const dense = nearestMark(scene, true, x, y, radius);
  if (dense) return { kind: 'dense', placed: dense };

  let best: PlacedSegment | null = null;
  let bestDistance = Infinity;
  for (const placed of scene.segments) {
    if (x < placed.left || x > placed.right) continue;
    if (placed.band) {
      if (y >= placed.band.top && y <= placed.band.bottom) return { kind: 'segment', placed };
      continue;
    }
    const { categoryId, observableName } = placed.segment;
    if (row && (row.categoryId !== categoryId || row.observableName !== observableName)) continue;
    const distance = Math.abs(y - placed.y);
    if (distance <= radius && distance < bestDistance) {
      best = placed;
      bestDistance = distance;
    }
  }
  return best && { kind: 'segment', placed: best };
}
