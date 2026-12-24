/**
 * Disposition des annotations à l'écran : géométrie pure, sans Pixi.
 *
 * Toutes les longueurs sont en pixels écran, dans le repère d'`overlayRoot`.
 */
import type { ResolvedAnnotation } from '@actograph/core';
import { clamp, isInRect } from '../interaction/screen-geometry';
import type { AnnotationChangeEvent, RowAnchor, ScreenRect } from '../interaction/types';
import type { AnnotationTextCache } from './annotation-text';

export const BUBBLE_MAX_TEXT_WIDTH_PX = 220;
export const BUBBLE_MAX_LINES = 8;
export const BUBBLE_PADDING_PX = 8;
export const ZONE_LABEL_PADDING_PX = 4;
export const PIN_RADIUS_PX = 7;
const LINE_HEIGHT_RATIO = 1.25;

export interface Point {
  x: number;
  y: number;
}

export interface NoteLayout {
  id: string;
  kind: 'note';
  tip: Point;
  /** Pastille à la pointe (infobulle sur un graphe interactif). */
  pin: boolean;
  /** `null` : infobulle fermée. */
  bubble: ScreenRect | null;
  lines: string[];
  /** Du bord de la bulle à la pointe ; `null` si la bulle couvre la pointe. */
  arrow: { from: Point; to: Point } | null;
}

export interface ZoneLayout {
  id: string;
  kind: 'zone';
  /** Partie visible de la zone. */
  rect: ScreenRect;
  /** Abscisse du vrai début, `null` s'il est hors du tracé. */
  startX: number | null;
  /** Abscisse de la vraie fin, `null` si elle est hors du tracé. */
  endX: number | null;
  /** Libellé tronqué à la largeur visible, éventuellement vide. */
  label: string;
  /** Emplacement du libellé, `null` s'il est vide. */
  labelRect: ScreenRect | null;
}

export type AnnotationLayout = NoteLayout | ZoneLayout;

export type AnnotationPart = 'bubble' | 'tip' | 'pin' | 'zone-label' | 'zone-start' | 'zone-end';

export interface LayoutEnvironment {
  plot: ScreenRect;
  /** Cadre dans lequel les bulles restent. */
  frame: { width: number; height: number };
  fontSize: number;
  timeToX(ms: number): number | null;
  getRowAnchor(categoryId: string, observableName?: string | null): RowAnchor | null;
  texts: AnnotationTextCache;
  /** Faux : les infobulles sont dessinées en bulles (export, graphe non interactif). */
  collapsible: boolean;
  openedId: string | null;
}

/** Hauteur d'une ligne de texte. */
export const lineHeightOf = (fontSize: number): number => Math.round(fontSize * LINE_HEIGHT_RATIO);

/** L'annotation telle qu'elle serait avec ce patch (aperçu d'un glisser). */
export function applyAnnotationPatch(
  item: ResolvedAnnotation,
  patch: AnnotationChangeEvent['patch'],
): ResolvedAnnotation {
  const { categoryId, observableName, ...rest } = patch;
  const next: ResolvedAnnotation = { ...item, ...rest };
  if (categoryId !== undefined) next.categoryId = categoryId ?? undefined;
  if (observableName !== undefined) next.observableName = observableName ?? undefined;
  return next;
}

function layoutNote(item: ResolvedAnnotation, env: LayoutEnvironment): NoteLayout | null {
  const x = env.timeToX(item.atMs);
  if (x === null || !Number.isFinite(x)) return null;
  if (x < env.plot.left - 0.5 || x > env.plot.right + 0.5) return null;

  let y: number;
  if (item.categoryId) {
    const anchor = env.getRowAnchor(item.categoryId, item.observableName);
    if (!anchor) return null;
    y = anchor.y;
  } else {
    y = env.plot.top + (item.yRatio ?? 0.5) * (env.plot.bottom - env.plot.top);
  }
  if (!Number.isFinite(y)) return null;

  const tip = { x, y };
  const collapsed = item.show === 'hover' && env.collapsible;
  const note: NoteLayout = {
    id: item.id, kind: 'note', tip, pin: collapsed, bubble: null, lines: [], arrow: null,
  };
  if (collapsed && env.openedId !== item.id) return note;

  const text = env.texts.wrap(item.id, item.text, env.fontSize, BUBBLE_MAX_TEXT_WIDTH_PX, BUBBLE_MAX_LINES);
  note.lines = text.lines;
  const width = Math.ceil(text.width) + 2 * BUBBLE_PADDING_PX;
  const height = Math.max(1, note.lines.length) * lineHeightOf(env.fontSize) + 2 * BUBBLE_PADDING_PX;
  // `offset` place le centre de la bulle par rapport à la pointe.
  const left = clamp(x + item.offset.dx - width / 2, 0, Math.max(0, env.frame.width - width));
  const top = clamp(y + item.offset.dy - height / 2, 0, Math.max(0, env.frame.height - height));
  const bubble = { left, top, right: left + width, bottom: top + height };
  note.bubble = bubble;

  const from = { x: clamp(x, bubble.left, bubble.right), y: clamp(y, bubble.top, bubble.bottom) };
  if (from.x !== x || from.y !== y) note.arrow = { from, to: tip };
  return note;
}

function layoutZone(item: ResolvedAnnotation, env: LayoutEnvironment): ZoneLayout | null {
  const a = env.timeToX(item.atMs);
  const b = env.timeToX(item.toMs ?? item.atMs);
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const { plot } = env;

  let top = plot.top;
  let bottom = plot.bottom;
  if (item.categoryId) {
    const anchor = env.getRowAnchor(item.categoryId, item.observableName);
    if (!anchor) return null;
    top = Math.max(top, anchor.top);
    bottom = Math.min(bottom, anchor.bottom);
  }
  const start = Math.min(a, b);
  const end = Math.max(a, b);
  const left = Math.max(start, plot.left);
  const right = Math.min(end, plot.right);
  if (right <= left || bottom <= top) return null;

  const { label, width } = env.texts.truncate(
    item.id, item.text, env.fontSize, right - left - 2 * ZONE_LABEL_PADDING_PX,
  );
  const labelLeft = left + ZONE_LABEL_PADDING_PX;
  const labelTop = top + ZONE_LABEL_PADDING_PX;
  return {
    id: item.id,
    kind: 'zone',
    rect: { left, top, right, bottom },
    startX: start >= plot.left && start <= plot.right ? start : null,
    endX: end >= plot.left && end <= plot.right ? end : null,
    label,
    labelRect: label ? {
      left: labelLeft, top: labelTop, right: labelLeft + width, bottom: labelTop + lineHeightOf(env.fontSize),
    } : null,
  };
}

/**
 * Annotations visibles, de dessous en dessus : les zones puis les notes, dans
 * l'ordre des données. Une annotation sans ligne affichée ou hors du tracé est
 * absente.
 */
export function layoutAnnotations(
  items: readonly ResolvedAnnotation[],
  env: LayoutEnvironment,
): AnnotationLayout[] {
  const zones: AnnotationLayout[] = [];
  const notes: AnnotationLayout[] = [];
  for (const item of items) {
    if (item.kind === 'zone') {
      const zone = layoutZone(item, env);
      if (zone) zones.push(zone);
    } else {
      const note = layoutNote(item, env);
      if (note) notes.push(note);
    }
  }
  return [...zones, ...notes];
}

/** Bord de zone à portée. Dans une zone étroite, le milieu reste du vide. */
function zoneEdge(zone: ZoneLayout, x: number, y: number, radius: number): 'zone-start' | 'zone-end' | null {
  const { rect } = zone;
  if (y < rect.top || y > rect.bottom) return null;
  const within = x >= rect.left && x <= rect.right;
  const tolerance = within ? Math.min(radius, (rect.right - rect.left) / 3) : radius;
  const toStart = zone.startX === null ? Infinity : Math.abs(x - zone.startX);
  const toEnd = zone.endX === null ? Infinity : Math.abs(x - zone.endX);
  if (Math.min(toStart, toEnd) > tolerance) return null;
  return toStart <= toEnd ? 'zone-start' : 'zone-end';
}

/** Vrai sur le libellé, élargi vers le bas dans la zone : au doigt, une ligne de texte est étroite. */
function isOnLabel({ rect, labelRect }: ZoneLayout, x: number, y: number, radius: number): boolean {
  return labelRect !== null && isInRect({
    left: labelRect.left, top: rect.top, right: labelRect.right,
    bottom: Math.min(rect.bottom, labelRect.bottom + radius / 2),
  }, x, y);
}

const PARTS = ['tip', 'bubble', 'pin', 'label', 'edge'] as const;

function partAt(
  layout: AnnotationLayout,
  part: (typeof PARTS)[number],
  x: number,
  y: number,
  radius: number,
): AnnotationPart | null {
  if (layout.kind === 'zone') {
    if (part === 'label') return isOnLabel(layout, x, y, radius) ? 'zone-label' : null;
    return part === 'edge' ? zoneEdge(layout, x, y, radius) : null;
  }
  if (part === 'bubble') {
    return layout.bubble && isInRect(layout.bubble, x, y) ? 'bubble' : null;
  }
  const distance = Math.hypot(x - layout.tip.x, y - layout.tip.y);
  if (part === 'tip') return !layout.pin && distance <= radius ? 'tip' : null;
  if (part === 'pin') return layout.pin && distance <= Math.max(radius, PIN_RADIUS_PX) ? 'pin' : null;
  return null;
}

/**
 * Partie sous le pointeur : pointe, bulle, pastille, libellé puis bords de
 * zone ; à partie égale, l'annotation du dessus. Le reste d'une zone est du
 * vide : on peut y annoter.
 */
export function hitTestAnnotations(
  layouts: readonly AnnotationLayout[],
  x: number,
  y: number,
  radius: number,
): { id: string; part: AnnotationPart } | null {
  for (const wanted of PARTS) {
    for (let i = layouts.length - 1; i >= 0; i--) {
      const layout = layouts[i]!;
      const part = partAt(layout, wanted, x, y, radius);
      if (part) return { id: layout.id, part };
    }
  }
  return null;
}
