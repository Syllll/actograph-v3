/**
 * Disposition des annotations à l'écran : géométrie pure, sans Pixi.
 *
 * Toutes les longueurs sont en pixels écran, dans le repère d'`overlayRoot`.
 */
import type { ResolvedAnnotation } from '@actograph/core';
import type { AnnotationChangeEvent, RowAnchor } from '../interaction/types';

export const BUBBLE_MAX_TEXT_WIDTH_PX = 220;
export const BUBBLE_MAX_LINES = 8;
export const BUBBLE_PADDING_PX = 8;
export const ZONE_LABEL_PADDING_PX = 4;
export const PIN_RADIUS_PX = 7;
export const LINE_HEIGHT_RATIO = 1.25;
const ELLIPSIS = '…';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface NoteLayout {
  id: string;
  kind: 'note';
  tip: Point;
  /** Pastille à la pointe (infobulle sur un graphe interactif). */
  pin: boolean;
  /** `null` : infobulle fermée. */
  bubble: Rect | null;
  lines: string[];
  /** Du bord de la bulle à la pointe ; `null` si la bulle couvre la pointe. */
  arrow: { from: Point; to: Point } | null;
}

export interface ZoneLayout {
  id: string;
  kind: 'zone';
  /** Partie visible de la zone. */
  rect: Rect;
  /** Abscisse du vrai début, `null` s'il est hors du tracé. */
  startX: number | null;
  /** Abscisse de la vraie fin, `null` si elle est hors du tracé. */
  endX: number | null;
  /** Libellé tronqué à la largeur visible, éventuellement vide. */
  label: string;
}

export type AnnotationLayout = NoteLayout | ZoneLayout;

export type AnnotationPart = 'bubble' | 'tip' | 'pin' | 'zone' | 'zone-start' | 'zone-end';

export interface LayoutEnvironment {
  plot: Rect;
  /** Cadre dans lequel les bulles restent. */
  frame: { width: number; height: number };
  fontSize: number;
  timeToX(ms: number): number | null;
  getRowAnchor(categoryId: string, observableName?: string | null): RowAnchor | null;
  measure(text: string): number;
  /** Faux : les infobulles sont dessinées en bulles (export, graphe non interactif). */
  collapsible: boolean;
  openedId: string | null;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

function withEllipsis(text: string, maxWidth: number, measure: (t: string) => number): string {
  const chars = Array.from(text.trimEnd());
  while (chars.length > 0 && measure(chars.join('') + ELLIPSIS) > maxWidth) chars.pop();
  const result = chars.join('').trimEnd() + ELLIPSIS;
  return measure(result) > maxWidth ? '' : result;
}

/** Texte sur une ligne, coupé par des points de suspension s'il dépasse. */
export function truncateText(text: string, maxWidth: number, measure: (t: string) => number): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (measure(line) <= maxWidth) return line;
  return withEllipsis(line, maxWidth, measure);
}

/** Retour à la ligne par mots (un mot trop long est coupé), `maxLines` lignes au plus. */
export function wrapText(
  text: string,
  maxWidth: number,
  maxLines: number,
  measure: (t: string) => number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.trim().split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const char of Array.from(word)) {
        if (line && measure(line + char) > maxWidth) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
      if (lines.length > maxLines) break;
    }
    lines.push(line);
    if (lines.length > maxLines) break;
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = withEllipsis(kept[maxLines - 1]!, maxWidth, measure);
  return kept;
}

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

  note.lines = wrapText(item.text, BUBBLE_MAX_TEXT_WIDTH_PX, BUBBLE_MAX_LINES, env.measure);
  const textWidth = note.lines.reduce((max, line) => Math.max(max, env.measure(line)), 0);
  const width = Math.ceil(textWidth) + 2 * BUBBLE_PADDING_PX;
  const height = Math.max(1, note.lines.length) * Math.round(env.fontSize * LINE_HEIGHT_RATIO)
    + 2 * BUBBLE_PADDING_PX;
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

  return {
    id: item.id,
    kind: 'zone',
    rect: { left, top, right, bottom },
    startX: start >= plot.left && start <= plot.right ? start : null,
    endX: end >= plot.left && end <= plot.right ? end : null,
    label: truncateText(item.text, right - left - 2 * ZONE_LABEL_PADDING_PX, env.measure),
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

function inside(rect: Rect, x: number, y: number): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

/** Bord de zone à portée. Dans une zone étroite, le corps reste saisissable au milieu. */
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

function partAt(
  layout: AnnotationLayout,
  part: 'tip' | 'bubble' | 'pin' | 'edge' | 'zone',
  x: number,
  y: number,
  radius: number,
): AnnotationPart | null {
  if (layout.kind === 'zone') {
    if (part === 'edge') return zoneEdge(layout, x, y, radius);
    return part === 'zone' && inside(layout.rect, x, y) ? 'zone' : null;
  }
  if (part === 'bubble') {
    return layout.bubble && inside(layout.bubble, x, y) ? 'bubble' : null;
  }
  const distance = Math.hypot(x - layout.tip.x, y - layout.tip.y);
  if (part === 'tip') return !layout.pin && distance <= radius ? 'tip' : null;
  if (part === 'pin') return layout.pin && distance <= Math.max(radius, PIN_RADIUS_PX) ? 'pin' : null;
  return null;
}

/**
 * Partie sous le pointeur : pointe, bulle, pastille, bords de zone puis corps
 * de zone ; à partie égale, l'annotation du dessus.
 */
export function hitTestAnnotations(
  layouts: readonly AnnotationLayout[],
  x: number,
  y: number,
  radius: number,
): { id: string; part: AnnotationPart } | null {
  for (const wanted of ['tip', 'bubble', 'pin', 'edge', 'zone'] as const) {
    for (let i = layouts.length - 1; i >= 0; i--) {
      const layout = layouts[i]!;
      const part = partAt(layout, wanted, x, y, radius);
      if (part) return { id: layout.id, part };
    }
  }
  return null;
}
