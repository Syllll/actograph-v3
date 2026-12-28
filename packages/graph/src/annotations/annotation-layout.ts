/**
 * Disposition des annotations à l'écran : géométrie pure, sans Pixi.
 *
 * Toutes les longueurs sont en pixels écran, dans le repère d'`overlayRoot`.
 */
import {
  resolveAnnotationShape,
  type AnnotationColor,
  type NoteShape,
  type ResolvedAnnotation,
} from '@actograph/core';
import { clamp, isInRect } from '../interaction/screen-geometry';
import type { AnnotationChangeEvent, RowAnchor, ScreenRect } from '../interaction/types';
import { BLOCK_ARROW_FLARE_PX, BLOCK_ARROW_HEAD_PX, NOTE_SHAPES, type EpisodeShape } from './annotation-shapes';
import type { AnnotationTextCache } from './annotation-text';

export const BUBBLE_MAX_TEXT_WIDTH_PX = 220;
export const BUBBLE_MAX_LINES = 8;
/** Bulle d'un texte trop long pour la précédente : un verbatim se lit en entier. */
const LONG_BUBBLE_MAX_TEXT_WIDTH_PX = 340;
const LONG_BUBBLE_MAX_LINES = 14;
export const ZONE_LABEL_PADDING_PX = 4;
export const PIN_RADIUS_PX = 7;
const EPISODE_PADDING_PX = 5;
/** Largeur libre à partir de laquelle le texte tient dans la flèche ; sinon il est écrit à côté. */
const EPISODE_INSIDE_MIN_PX = 90;
const EPISODE_SIDE_TEXT_WIDTH_PX = 170;
const EPISODE_MAX_LINES = 6;
/** Une durée très courte se voit et se touche encore. */
const EPISODE_MIN_WIDTH_PX = 12;
const SPAN_HEIGHT_PX = 14;
const LINE_HEIGHT_RATIO = 1.25;

export interface Point {
  x: number;
  y: number;
}

export interface NoteLayout {
  id: string;
  kind: 'note';
  shape: NoteShape;
  color: AnnotationColor;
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
  color: AnnotationColor;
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

/** Durée dessinée à une hauteur choisie : flèche épaisse ou double flèche. */
export interface EpisodeLayout {
  id: string;
  kind: 'episode';
  shape: EpisodeShape;
  color: AnnotationColor;
  /** Emprise de la partie visible de la forme. */
  rect: ScreenRect;
  /** Ordonnée de la ligne visée : `offset.dy` s'y ajoute. */
  rowY: number;
  startX: number | null;
  endX: number | null;
  lines: string[];
  /** Emplacement du texte, `null` s'il est vide. */
  textRect: ScreenRect | null;
  /** Vrai : le texte est hors de la forme, sur un fond clair. */
  textAside: boolean;
}

export type AnnotationLayout = NoteLayout | ZoneLayout | EpisodeLayout;

export type AnnotationPart = 'bubble' | 'tip' | 'pin' | 'zone-label' | 'zone-start' | 'zone-end';

export interface LayoutEnvironment {
  plot: ScreenRect;
  /** Cadre dans lequel les bulles restent. */
  frame: { width: number; height: number };
  fontSize: number;
  timeToX(ms: number): number | null;
  getRowAnchor(categoryId: string, observableName?: string | null): Pick<RowAnchor, 'y' | 'top' | 'bottom'> | null;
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

/** Ordonnée visée par l'annotation, `null` si sa ligne n'est pas affichée. */
function anchorY(item: ResolvedAnnotation, env: LayoutEnvironment): number | null {
  const y = item.categoryId
    ? env.getRowAnchor(item.categoryId, item.observableName)?.y
    : env.plot.top + (item.yRatio ?? 0.5) * (env.plot.bottom - env.plot.top);
  return y !== undefined && Number.isFinite(y) ? y : null;
}

function layoutNote(item: ResolvedAnnotation, env: LayoutEnvironment): NoteLayout | null {
  const x = env.timeToX(item.atMs);
  if (x === null || !Number.isFinite(x)) return null;
  if (x < env.plot.left - 0.5 || x > env.plot.right + 0.5) return null;
  const y = anchorY(item, env);
  if (y === null) return null;

  const shape = resolveAnnotationShape('note', item.shape);
  const { padding } = NOTE_SHAPES[shape];
  const tip = { x, y };
  const collapsed = item.show === 'hover' && env.collapsible;
  const note: NoteLayout = {
    id: item.id, kind: 'note', shape, color: item.color, tip, pin: collapsed, bubble: null, lines: [], arrow: null,
  };
  if (collapsed && env.openedId !== item.id) return note;

  const text = env.texts.wrapToFit(item.id, item.text, env.fontSize, [
    { maxWidth: BUBBLE_MAX_TEXT_WIDTH_PX, maxLines: BUBBLE_MAX_LINES },
    {
      maxWidth: clamp(env.frame.width - 2 * padding, BUBBLE_MAX_TEXT_WIDTH_PX, LONG_BUBBLE_MAX_TEXT_WIDTH_PX),
      maxLines: LONG_BUBBLE_MAX_LINES,
    },
  ]);
  note.lines = text.lines;
  const width = Math.ceil(text.width) + 2 * padding;
  const height = Math.max(1, note.lines.length) * lineHeightOf(env.fontSize) + 2 * padding;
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
    color: item.color,
    rect: { left, top, right, bottom },
    startX: start >= plot.left && start <= plot.right ? start : null,
    endX: end >= plot.left && end <= plot.right ? end : null,
    label,
    labelRect: label ? {
      left: labelLeft, top: labelTop, right: labelLeft + width, bottom: labelTop + lineHeightOf(env.fontSize),
    } : null,
  };
}

/** Partie visible d'une durée ; `startX` et `endX` : ses vrais bouts, `null` hors du tracé. */
function visibleSpan(item: ResolvedAnnotation, env: LayoutEnvironment): {
  left: number; right: number; startX: number | null; endX: number | null;
} | null {
  const start = env.timeToX(item.atMs);
  const end = env.timeToX(item.toMs ?? item.atMs);
  if (start === null || end === null || !Number.isFinite(start) || !Number.isFinite(end)) return null;
  const { plot } = env;
  const left = Math.max(start, plot.left);
  const right = Math.min(end, plot.right);
  if (right <= left) return null;
  return { left, right, startX: start === left ? start : null, endX: end === right ? end : null };
}

const boxAt = (left: number, top: number, width: number, height: number): ScreenRect =>
  ({ left, top, right: left + width, bottom: top + height });

function layoutEpisode(shape: EpisodeShape, item: ResolvedAnnotation, env: LayoutEnvironment): EpisodeLayout | null {
  const span = visibleSpan(item, env);
  const rowY = anchorY(item, env);
  if (!span || rowY === null) return null;
  const { frame, fontSize } = env;
  const { left, startX, endX } = span;
  const right = Math.max(span.right, left + EPISODE_MIN_WIDTH_PX);
  const room = right - left - 2 * EPISODE_PADDING_PX - BLOCK_ARROW_HEAD_PX / 2;
  const inside = shape === 'arrow' && room >= EPISODE_INSIDE_MIN_PX;

  const text = env.texts.wrap(
    item.id, item.text, fontSize, inside ? room : EPISODE_SIDE_TEXT_WIDTH_PX, EPISODE_MAX_LINES,
  );
  const lines = item.text.trim() ? text.lines : [];
  const textWidth = Math.ceil(text.width);
  const textHeight = lines.length * lineHeightOf(fontSize);
  const bodyHeight = (inside ? Math.max(textHeight, lineHeightOf(fontSize)) : lineHeightOf(fontSize))
    + 2 * EPISODE_PADDING_PX;
  const height = shape === 'arrow' ? bodyHeight + 2 * BLOCK_ARROW_FLARE_PX : SPAN_HEIGHT_PX;
  const middle = clamp(rowY + item.offset.dy, height / 2, Math.max(height / 2, frame.height - height / 2));
  const rect = { left, right, top: middle - height / 2, bottom: middle + height / 2 };

  let textRect: ScreenRect | null = null;
  if (lines.length && inside) {
    textRect = boxAt(left + EPISODE_PADDING_PX, middle - textHeight / 2, textWidth, textHeight);
  } else if (lines.length && shape === 'arrow') {
    // À droite de la flèche, à gauche si la place manque.
    const after = right + EPISODE_PADDING_PX;
    const before = left - EPISODE_PADDING_PX - textWidth;
    const x = after + textWidth <= frame.width || before < 0 ? after : before;
    textRect = boxAt(x, clamp(middle - textHeight / 2, 0, Math.max(0, frame.height - textHeight)), textWidth, textHeight);
  } else if (lines.length) {
    // Sous la double flèche, au-dessus si la place manque.
    const x = clamp((left + right - textWidth) / 2, 0, Math.max(0, frame.width - textWidth));
    const y = rect.bottom + textHeight <= frame.height ? rect.bottom : rect.top - textHeight;
    textRect = boxAt(x, y, textWidth, textHeight);
  }
  return {
    id: item.id, kind: 'episode', shape, color: item.color, rect, rowY, startX, endX, lines, textRect, textAside: !inside,
  };
}

/**
 * Annotations visibles, de dessous en dessus : les zones, les flèches puis les notes, dans
 * l'ordre des données. Une annotation sans ligne affichée ou hors du tracé est
 * absente.
 */
export function layoutAnnotations(
  items: readonly ResolvedAnnotation[],
  env: LayoutEnvironment,
): AnnotationLayout[] {
  const zones: AnnotationLayout[] = [];
  const episodes: AnnotationLayout[] = [];
  const notes: AnnotationLayout[] = [];
  for (const item of items) {
    if (item.kind === 'note') {
      const note = layoutNote(item, env);
      if (note) notes.push(note);
      continue;
    }
    const shape = resolveAnnotationShape('zone', item.shape);
    const layout = shape === 'band' ? layoutZone(item, env) : layoutEpisode(shape, item, env);
    if (layout) (layout.kind === 'zone' ? zones : episodes).push(layout);
  }
  return [...zones, ...episodes, ...notes];
}

/** Bord de zone à portée. Dans une zone étroite, le milieu reste du vide. */
function zoneEdge(zone: ZoneLayout | EpisodeLayout, x: number, y: number, radius: number): 'zone-start' | 'zone-end' | null {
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
  if (layout.kind === 'episode') {
    // Les bouts d'abord : le texte et le corps couvrent toute la forme.
    if (part !== 'label') return null;
    return zoneEdge(layout, x, y, radius)
      ?? (isInRect(layout.rect, x, y) || (layout.textRect && isInRect(layout.textRect, x, y)) ? 'zone-label' : null);
  }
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
