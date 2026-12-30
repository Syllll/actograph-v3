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
  type ZoneShape,
} from '@actograph/core';
import { clamp, isInRect } from '../interaction/screen-geometry';
import type { AnnotationChangeEvent, PlotRow, RowAnchor, ScreenRect } from '../interaction/types';
import {
  BLOCK_ARROW_FLARE_PX, BLOCK_ARROW_HEAD_PX, NOTE_SHAPES, tallArrowHead, type EpisodeShape,
} from './annotation-shapes';
import type { AnnotationTextCache, TextRoom } from './annotation-text';
import { extentOfRows, type VerticalExtent } from './zone-rows';

export const BUBBLE_MAX_TEXT_WIDTH_PX = 220;
export const BUBBLE_MAX_LINES = 8;
/** Bulle d'un texte trop long pour la précédente : un verbatim se lit en entier. */
const LONG_BUBBLE_MAX_TEXT_WIDTH_PX = 340;
const LONG_BUBBLE_MAX_LINES = 14;
export const ZONE_LABEL_PADDING_PX = 4;
export const PIN_RADIUS_PX = 7;
const EPISODE_PADDING_PX = 5;
/** Largeur libre à partir de laquelle un long texte va dans la flèche ; en dessous, seulement s'il est court. */
const EPISODE_INSIDE_MIN_PX = 90;
const EPISODE_SHORT_MAX_LINES = 2;
const EPISODE_SIDE_TEXT_WIDTH_PX = 170;
const EPISODE_MAX_LINES = 6;
/** Titre d'une bande trop étroite pour lui : lignes au plus quand il déborde à droite. */
const BAND_ASIDE_MAX_LINES = 4;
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

/** Durée qui prend la hauteur de ses lignes, ou de tout le tracé. Le graphe se voit au travers. */
export interface ZoneLayout {
  id: string;
  kind: 'zone';
  shape: ZoneShape;
  color: AnnotationColor;
  /** Partie visible de la zone. */
  rect: ScreenRect;
  /** Abscisse du vrai début, `null` s'il est hors du tracé. */
  startX: number | null;
  /** Abscisse de la vraie fin, `null` si elle est hors du tracé. */
  endX: number | null;
  /** Vrai : le texte monte le long d'une bande trop étroite pour lui. */
  vertical: boolean;
  /** Lignes affichées dans la place visible. */
  lines: string[];
  /** Emplacement du texte, `null` s'il est vide. */
  textRect: ScreenRect | null;
  /** Vrai : ses bords haut et bas se déplacent. */
  resizableY: boolean;
}

/** Durée dessinée à une hauteur libre : flèche épaisse ou double flèche. */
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
  /** Vrai : en déplaçant son bord haut ou bas, elle prend la hauteur des lignes. */
  resizableY: boolean;
}

export type AnnotationLayout = NoteLayout | ZoneLayout | EpisodeLayout;

export type AnnotationPart = 'bubble' | 'tip' | 'pin' | 'zone-label' | 'zone-edge';

/** Bords d'une zone sous le pointeur ; les deux à un coin. */
export interface ZoneEdges {
  x?: 'start' | 'end';
  y?: 'top' | 'bottom';
}

export interface LayoutEnvironment {
  plot: ScreenRect;
  /** Cadre dans lequel les bulles restent. */
  frame: { width: number; height: number };
  fontSize: number;
  timeToX(ms: number): number | null;
  getRowAnchor(categoryId: string, observableName?: string | null): Pick<RowAnchor, 'y' | 'top' | 'bottom'> | null;
  getPlotRows(): PlotRow[];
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
  const { categoryId, observableName, rows, ...rest } = patch;
  const next: ResolvedAnnotation = { ...item, ...rest };
  if (rows !== undefined) next.rows = rows ?? undefined;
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
  // Un instant posé au bord du tracé est arrondi à la milliseconde : il peut le dépasser d'une fraction de pixel.
  const isShown = (x: number, edge: number) => Math.abs(x - edge) < 0.5;
  return { left, right, startX: isShown(start, left) ? left : null, endX: isShown(end, right) ? right : null };
}

const boxAt = (left: number, top: number, width: number, height: number): ScreenRect =>
  ({ left, top, right: left + width, bottom: top + height });

/** Place du texte à côté d'une forme : à droite, à gauche si la place manque. */
function besideRect(rect: ScreenRect, width: number, height: number, { frame }: LayoutEnvironment): ScreenRect {
  const after = rect.right + EPISODE_PADDING_PX;
  const before = rect.left - EPISODE_PADDING_PX - width;
  const left = after + width <= frame.width || before < 0 ? after : before;
  const top = (rect.top + rect.bottom - height) / 2;
  return boxAt(left, clamp(top, 0, Math.max(0, frame.height - height)), width, height);
}

/** Place du texte sous un trait horizontal, au-dessus si elle manque. */
function underLine(rect: ScreenRect, width: number, height: number, { frame }: LayoutEnvironment): ScreenRect {
  const left = clamp((rect.left + rect.right - width) / 2, 0, Math.max(0, frame.width - width));
  return boxAt(left, rect.bottom + height <= frame.height ? rect.bottom : rect.top - height, width, height);
}

/** Places du texte d'une flèche, dans l'ordre : dedans s'il y tient, sinon à côté. */
const arrowTextRooms = (width: number, maxLines: number): TextRoom[] => {
  const room = Math.floor(width);
  const aside = { maxWidth: EPISODE_SIDE_TEXT_WIDTH_PX, maxLines: EPISODE_MAX_LINES };
  return room > 0 && maxLines > 0 ? [{ maxWidth: room, maxLines, wholeWords: true }, aside] : [aside];
};

/** Une zone et sa place, avant celle de son texte. */
interface ZoneBox extends Pick<ZoneLayout, 'rect' | 'startX' | 'endX'> {
  shape: ZoneShape;
  item: ResolvedAnnotation;
}

/** Zone qui prend la hauteur de ses lignes ; une bande sans ligne, celle du tracé. */
function zoneBox(shape: ZoneShape, item: ResolvedAnnotation, env: LayoutEnvironment): ZoneBox | null {
  const span = visibleSpan(item, env);
  const { plot } = env;
  const extent = item.rows ? zoneExtent(item.rows, env.getPlotRows(), env) : plot;
  if (!span || !extent) return null;
  const top = Math.max(plot.top, extent.top);
  const bottom = Math.min(plot.bottom, extent.bottom);
  if (bottom <= top) return null;
  const { left, right, startX, endX } = span;
  return { shape, item, rect: { left, top, right, bottom }, startX, endX };
}

function layoutZone(box: ZoneBox, boxes: readonly ZoneBox[], env: LayoutEnvironment): ZoneLayout {
  const { shape, item, rect, startX, endX } = box;
  const plotRows = env.getPlotRows();
  return {
    id: item.id, kind: 'zone', shape, color: item.color, rect, startX, endX, ...zoneText(box, boxes, env),
    resizableY: plotRows.length > 0 && (!item.rows || extentOfRows(plotRows, item.rows) !== null),
  };
}

/**
 * De la plus haute à la plus basse des lignes couvertes. Si aucune n'a de place sur
 * l'axe (arrière-plan, trait vertical) : l'étendue où elles sont dessinées.
 */
function zoneExtent(
  covered: NonNullable<ResolvedAnnotation['rows']>, plotRows: readonly PlotRow[], env: LayoutEnvironment,
): VerticalExtent | null {
  const extent = extentOfRows(plotRows, covered);
  if (extent) return extent;
  const drawn = covered.flatMap(({ categoryId }) => env.getRowAnchor(categoryId) ?? []);
  return drawn.length ? {
    top: Math.min(...drawn.map(({ top }) => top)), bottom: Math.max(...drawn.map(({ bottom }) => bottom)),
  } : null;
}

type BandRoom = TextRoom & { vertical?: boolean };

/**
 * Places du titre d'une bande, dans l'ordre : dedans, ou en débordant à droite jusqu'à la zone
 * suivante. Dedans, la fin peut manquer si la hauteur est trop faible. Quand un mot est plus
 * large que la bande, le titre monte le long d'elle. Un mot n'est jamais réparti sur deux lignes.
 */
function bandTextRooms(box: ZoneBox, boxes: readonly ZoneBox[], env: LayoutEnvironment): BandRoom[] {
  const { rect } = box;
  const lineHeight = lineHeightOf(env.fontSize);
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;
  const inside = {
    maxWidth: Math.floor(width - 2 * ZONE_LABEL_PADDING_PX), maxLines: Math.floor(height / lineHeight), wholeWords: true,
  };
  if (inside.maxWidth <= 0) return [];
  const free = asideWidth(box, boxes, Math.min(inside.maxLines, BAND_ASIDE_MAX_LINES) * lineHeight, env);
  const aside = { ...inside, maxWidth: free, maxLines: Math.min(inside.maxLines, BAND_ASIDE_MAX_LINES) };
  const upright = {
    maxWidth: Math.floor(height - 2 * ZONE_LABEL_PADDING_PX), maxLines: Math.floor(width / lineHeight),
    wholeWords: true, vertical: true,
  };
  const oneLine = { ...upright, maxLines: 1, joinLines: true };
  const cut = (room: BandRoom): BandRoom => ({ ...room, mayTruncate: true });
  const rooms: BandRoom[] = [
    inside, aside, cut(inside), upright, oneLine, cut(aside),
    { ...oneLine, wholeWords: false }, { ...inside, maxLines: 1, wholeWords: false },
  ];
  return rooms.filter((room) => room.maxWidth >= inside.maxWidth && room.maxLines > 0 && (!room.vertical || upright.maxLines > 0));
}

/** Largeur libre pour un titre qui déborde de sa bande, 0 si son début est hors champ. */
function asideWidth({ rect, startX }: ZoneBox, boxes: readonly ZoneBox[], height: number, { frame }: LayoutEnvironment): number {
  if (startX === null) return 0;
  const limit = boxes.reduce((x, { rect: other }) => (
    other.left > rect.left && other.top < rect.top + height && other.bottom > rect.top ? Math.min(x, other.left) : x
  ), frame.width);
  return Math.min(EPISODE_SIDE_TEXT_WIDTH_PX, Math.floor(limit - rect.left - 2 * ZONE_LABEL_PADDING_PX));
}

function zoneText(
  box: ZoneBox, boxes: readonly ZoneBox[], env: LayoutEnvironment,
): Pick<ZoneLayout, 'lines' | 'textRect' | 'vertical'> {
  const { shape, item, rect, endX } = box;
  const { texts, fontSize } = env;
  const lineHeight = lineHeightOf(fontSize);
  if (!item.text.trim()) return { lines: [], textRect: null, vertical: false };
  if (shape === 'band') {
    const rooms = bandTextRooms(box, boxes, env);
    const { lines, width, room } = texts.wrapToFit(item.id, item.text, fontSize, rooms);
    // Même « … » peut être plus large que la partie encore visible après un zoom.
    if (!width || width > rooms[room]!.maxWidth) return { lines: [], textRect: null, vertical: false };
    const textHeight = lines.length * lineHeight;
    if (rooms[room]!.vertical) {
      const left = (rect.left + rect.right - textHeight) / 2;
      return { lines, textRect: boxAt(left, rect.top + ZONE_LABEL_PADDING_PX, textHeight, width), vertical: true };
    }
    const paddingY = Math.min(ZONE_LABEL_PADDING_PX, (rect.bottom - rect.top - textHeight) / 2);
    return {
      lines, vertical: false,
      textRect: boxAt(rect.left + ZONE_LABEL_PADDING_PX, rect.top + paddingY, width, textHeight),
    };
  }
  if (shape === 'span') {
    const { lines, width } = texts.wrapToFit(item.id, item.text, fontSize, arrowTextRooms(0, 0));
    const middle = (rect.top + rect.bottom) / 2;
    const line = { ...rect, top: middle - SPAN_HEIGHT_PX / 2, bottom: middle + SPAN_HEIGHT_PX / 2 };
    return { lines, vertical: false, textRect: underLine(line, Math.ceil(width), lines.length * lineHeight, env) };
  }
  const { head, flare } = tallArrowHead(rect);
  const heightOfBody = rect.bottom - rect.top;
  const maxLines = Math.min(EPISODE_MAX_LINES, Math.floor(heightOfBody / lineHeight));
  // À mi-hauteur, le texte peut avancer dans la pointe : d'autant moins qu'il a de lignes.
  const rooms = Array.from({ length: maxLines }, (_, index) => index + 1).flatMap((count) => {
    const slope = endX === null ? 0 : head * count * lineHeight / (heightOfBody + 2 * flare);
    return arrowTextRooms(rect.right - rect.left - 2 * EPISODE_PADDING_PX - slope, count).slice(0, -1);
  }).concat(arrowTextRooms(0, 0));
  const { lines, width, room: chosen } = texts.wrapToFit(item.id, item.text, fontSize, rooms);
  const height = lines.length * lineHeight;
  return {
    lines, vertical: false,
    textRect: chosen < rooms.length - 1
      ? boxAt(rect.left + EPISODE_PADDING_PX, (rect.top + rect.bottom - height) / 2, Math.ceil(width), height)
      : besideRect(rect, Math.ceil(width), height, env),
  };
}

function layoutEpisode(shape: EpisodeShape, item: ResolvedAnnotation, env: LayoutEnvironment): EpisodeLayout | null {
  const span = visibleSpan(item, env);
  const rowY = anchorY(item, env);
  if (!span || rowY === null) return null;
  const { frame, fontSize } = env;
  const { left, startX, endX } = span;
  const right = Math.max(span.right, left + EPISODE_MIN_WIDTH_PX);
  const room = right - left - 2 * EPISODE_PADDING_PX - BLOCK_ARROW_HEAD_PX / 2;

  const rooms: TextRoom[] = shape === 'arrow' && room >= EPISODE_INSIDE_MIN_PX
    ? [{ maxWidth: Math.floor(room), maxLines: EPISODE_MAX_LINES }]
    : arrowTextRooms(shape === 'arrow' ? room : 0, EPISODE_SHORT_MAX_LINES);
  const text = env.texts.wrapToFit(item.id, item.text, fontSize, rooms);
  const inside = shape === 'arrow' && rooms[text.room]!.maxWidth === Math.floor(room);
  const lines = item.text.trim() ? text.lines : [];
  const textWidth = Math.ceil(text.width);
  const textHeight = lines.length * lineHeightOf(fontSize);
  const bodyHeight = (inside ? Math.max(textHeight, lineHeightOf(fontSize)) : lineHeightOf(fontSize))
    + 2 * EPISODE_PADDING_PX;
  const height = shape === 'arrow' ? bodyHeight + 2 * BLOCK_ARROW_FLARE_PX : SPAN_HEIGHT_PX;
  const middle = clamp(rowY + item.offset.dy, height / 2, Math.max(height / 2, frame.height - height / 2));
  const rect = { left, right, top: middle - height / 2, bottom: middle + height / 2 };

  let textRect: ScreenRect | null = null;
  if (lines.length && inside) textRect = boxAt(left + EPISODE_PADDING_PX, middle - textHeight / 2, textWidth, textHeight);
  else if (lines.length) textRect = (shape === 'arrow' ? besideRect : underLine)(rect, textWidth, textHeight, env);
  return {
    id: item.id, kind: 'episode', shape, color: item.color, rect, rowY, startX, endX, lines, textRect, textAside: !inside,
    resizableY: env.getPlotRows().length > 0,
  };
}

/**
 * Annotations visibles, de dessous en dessus : les zones, les flèches puis les notes, dans
 * l'ordre des données. Une annotation sans ligne affichée ou hors du tracé est
 * absente.
 */
export function layoutAnnotations(
  items: readonly ResolvedAnnotation[],
  source: LayoutEnvironment,
): AnnotationLayout[] {
  // Lues une fois : toutes les zones se placent sur les mêmes lignes.
  const plotRows = source.getPlotRows();
  const env = { ...source, getPlotRows: () => plotRows };
  const boxes: ZoneBox[] = [];
  const episodes: AnnotationLayout[] = [];
  const notes: AnnotationLayout[] = [];
  for (const item of items) {
    if (item.kind === 'note') {
      const note = layoutNote(item, env);
      if (note) notes.push(note);
      continue;
    }
    const shape = resolveAnnotationShape('zone', item.shape);
    if (shape === 'band' || item.rows) {
      const box = zoneBox(shape, item, env);
      if (box) boxes.push(box);
    } else {
      const episode = layoutEpisode(shape, item, env);
      if (episode) episodes.push(episode);
    }
  }
  return [...boxes.map((box) => layoutZone(box, boxes, env)), ...episodes, ...notes];
}

/** Bord à portée parmi deux ; `null` pour un bord hors du tracé. */
function nearestEdge<T extends string>(
  at: number, low: number | null, high: number | null, tolerance: number, names: readonly [T, T],
): T | undefined {
  const toLow = low === null ? Infinity : Math.abs(at - low);
  const toHigh = high === null ? Infinity : Math.abs(at - high);
  if (Math.min(toLow, toHigh) > tolerance) return undefined;
  return toLow <= toHigh ? names[0] : names[1];
}

/**
 * Bords de zone à portée, deux à un coin. Dans une zone étroite ou basse, le
 * milieu reste libre. En haut et en bas la portée est moindre : les lignes du
 * graphe y sont proches, et on doit pouvoir les annoter. Une flèche à hauteur
 * libre est trop basse pour partager son corps : il la déplace, sa hauteur se
 * prend sur le trait et au-dehors.
 */
function zoneEdges(zone: ZoneLayout | EpisodeLayout, x: number, y: number, radius: number): ZoneEdges | null {
  const { left, top, right, bottom } = zone.rect;
  const reach = (inside: boolean, wanted: number, size: number) => (inside ? Math.min(wanted, size / 3) : wanted);
  const reachX = reach(x >= left && x <= right, radius, right - left);
  const insideY = y >= top && y <= bottom;
  const wantedY = insideY && zone.kind === 'episode' ? 2 : radius / 2;
  const reachY = zone.resizableY ? reach(insideY, wantedY, bottom - top) : 0;
  if (x < left - reachX || x > right + reachX || y < top - reachY || y > bottom + reachY) return null;
  const edges: ZoneEdges = {};
  const edgeX = nearestEdge(x, zone.startX, zone.endX, reachX, ['start', 'end']);
  const edgeY = zone.resizableY ? nearestEdge(y, top, bottom, reachY, ['top', 'bottom']) : undefined;
  if (edgeX) edges.x = edgeX;
  if (edgeY) edges.y = edgeY;
  return edgeX || edgeY ? edges : null;
}

/** Vrai sur le texte, élargi vers le bas dans la zone : au doigt, une ligne de texte est étroite. */
function isOnLabel({ rect, textRect }: ZoneLayout, x: number, y: number, radius: number): boolean {
  return textRect !== null && isInRect({
    ...textRect,
    top: textRect.top - rect.top <= ZONE_LABEL_PADDING_PX ? rect.top : textRect.top,
    bottom: Math.max(textRect.bottom, Math.min(rect.bottom, textRect.bottom + radius / 2)),
  }, x, y);
}

const PARTS = ['tip', 'bubble', 'pin', 'label', 'edge'] as const;

function partAt(
  layout: AnnotationLayout,
  part: (typeof PARTS)[number],
  x: number,
  y: number,
  radius: number,
): { part: AnnotationPart; edges?: ZoneEdges } | null {
  if (layout.kind !== 'note') {
    const edge = (): ReturnType<typeof partAt> => {
      const edges = zoneEdges(layout, x, y, radius);
      return edges && { part: 'zone-edge', edges };
    };
    if (layout.kind === 'zone') {
      if (part === 'label') return isOnLabel(layout, x, y, radius) ? { part: 'zone-label' } : null;
      return part === 'edge' ? edge() : null;
    }
    // Les bords d'abord : le corps couvre toute la forme. Un texte à côté ne les gêne pas.
    if (part !== 'label') return null;
    const { rect, textRect, textAside } = layout;
    if (textRect && textAside && isInRect(textRect, x, y)) return { part: 'zone-label' };
    return edge() ?? (isInRect(rect, x, y) ? { part: 'zone-label' } : null);
  }
  const notePart = notePartAt(layout, part, x, y, radius);
  return notePart && { part: notePart };
}

function notePartAt(
  layout: NoteLayout, part: (typeof PARTS)[number], x: number, y: number, radius: number,
): AnnotationPart | null {
  if (part === 'bubble') {
    return layout.bubble && isInRect(layout.bubble, x, y) ? 'bubble' : null;
  }
  const distance = Math.hypot(x - layout.tip.x, y - layout.tip.y);
  if (part === 'tip') return !layout.pin && distance <= radius ? 'tip' : null;
  if (part === 'pin') return layout.pin && distance <= Math.max(radius, PIN_RADIUS_PX) ? 'pin' : null;
  return null;
}

/**
 * Partie sous le pointeur : pointe, bulle, pastille, texte puis bords de
 * zone ; à partie égale, l'annotation du dessus. Le reste d'une zone est du
 * vide : on peut y annoter.
 */
export function hitTestAnnotations(
  layouts: readonly AnnotationLayout[],
  x: number,
  y: number,
  radius: number,
): { id: string; part: AnnotationPart; edges?: ZoneEdges } | null {
  for (const wanted of PARTS) {
    for (let i = layouts.length - 1; i >= 0; i--) {
      const layout = layouts[i]!;
      const part = partAt(layout, wanted, x, y, radius);
      if (part) return { id: layout.id, ...part };
    }
  }
  return null;
}
