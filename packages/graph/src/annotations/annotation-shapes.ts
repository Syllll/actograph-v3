/**
 * Formes des annotations : la place qu'elles prennent autour du texte et leur
 * tracé. Une forme de plus s'ajoute ici et dans `ANNOTATION_SHAPES`
 * (`@actograph/core`), sans condition ailleurs.
 *
 * Tracées avec `Graphics` seulement, pour l'export SVG.
 */
import type { Graphics } from 'pixi.js';
import { ANNOTATION_PAINTS, type AnnotationPaint, type NoteShape, type ZoneShape } from '@actograph/core';
import { clamp } from '../interaction/screen-geometry';
import type { ScreenRect } from '../interaction/types';
import type { EpisodeLayout, NoteLayout, Point, ZoneLayout } from './annotation-layout';

const CORNER_RADIUS_PX = 6;
const CORNER_STEPS = 5;
const ARROW_HEAD_PX = 7;
const TAIL_HALF_WIDTH_PX = 7;
export const HIGHLIGHT_WIDTH_PX = 2.5;
export const LABEL_FILL_ALPHA = 0.85;
/** Avancée de la pointe d'une flèche épaisse, et débord de cette pointe. */
export const BLOCK_ARROW_HEAD_PX = 14;
export const BLOCK_ARROW_FLARE_PX = 6;
/** Une zone laisse voir le graphe qu'elle couvre. */
const ZONE_FILL_ALPHA = 0.18;
const HANDLE_RADIUS_PX = 3.5;

export interface Pen {
  paint: AnnotationPaint;
  highlighted: boolean;
  /** Montre les poignées des bords d'une zone. */
  handles?: boolean;
}

interface NoteShapeSpec {
  /** Marge entre le texte et le bord. */
  padding: number;
  /** Texte de la teinte de l'annotation plutôt que gris foncé. */
  inkText: boolean;
  draw(graphics: Graphics, note: NoteLayout & { bubble: ScreenRect }, pen: Pen): void;
}

const flat = (points: readonly Point[]): number[] => points.flatMap(({ x, y }) => [x, y]);

/** Contour d'un rectangle arrondi, dans le sens des aiguilles d'une montre depuis le haut à gauche. */
export function roundedOutline({ left, top, right, bottom }: ScreenRect, radius: number): Point[] {
  const r = Math.min(radius, (right - left) / 2, (bottom - top) / 2);
  const corners = [
    { x: left + r, y: top + r, from: Math.PI },
    { x: right - r, y: top + r, from: 1.5 * Math.PI },
    { x: right - r, y: bottom - r, from: 0 },
    { x: left + r, y: bottom - r, from: 0.5 * Math.PI },
  ];
  return corners.flatMap(({ x, y, from }) => Array.from({ length: CORNER_STEPS + 1 }, (_, i) => {
    const angle = from + (i / CORNER_STEPS) * (Math.PI / 2);
    return { x: x + r * Math.cos(angle), y: y + r * Math.sin(angle) };
  }));
}

/** Points régulièrement espacés sur un contour fermé, d'environ `step` pixels. */
function spaced(outline: readonly Point[], step: number): Point[] {
  const sides = outline.map((from, i) => {
    const to = outline[(i + 1) % outline.length]!;
    return { from, to, length: Math.hypot(to.x - from.x, to.y - from.y) };
  });
  const perimeter = sides.reduce((sum, { length }) => sum + length, 0);
  const count = Math.max(6, Math.round(perimeter / step));
  const points: Point[] = [];
  let walked = 0;
  for (const { from, to, length } of sides) {
    while (points.length < count && (points.length * perimeter) / count < walked + length) {
      const ratio = ((points.length * perimeter) / count - walked) / length;
      points.push({ x: from.x + ratio * (to.x - from.x), y: from.y + ratio * (to.y - from.y) });
    }
    walked += length;
  }
  return points;
}

/**
 * Contour festonné : entre deux points du rectangle, `profile` donne la saillie
 * (de 0 à 1) aux positions `at`.
 */
function bumpyOutline(
  rect: ScreenRect,
  { step, height, radius, profile }: {
    step: number; height: number; radius: number; profile: ReadonlyArray<readonly [at: number, out: number]>;
  },
): Point[] {
  const inner = {
    left: rect.left + height, top: rect.top + height, right: rect.right - height, bottom: rect.bottom - height,
  };
  const base = spaced(roundedOutline(inner, radius), step);
  return base.flatMap((from, i) => {
    const to = base[(i + 1) % base.length]!;
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    // Sens horaire à l'écran : l'extérieur est à gauche du parcours.
    const normal = { x: (to.y - from.y) / length, y: -(to.x - from.x) / length };
    return profile.map(([at, out]) => ({
      x: from.x + at * (to.x - from.x) + normal.x * out * height,
      y: from.y + at * (to.y - from.y) + normal.y * out * height,
    }));
  });
}

const CLOUD = {
  step: 20, height: 7, radius: 14,
  profile: [[0, 0], [0.12, 0.55], [0.3, 0.9], [0.5, 1], [0.7, 0.9], [0.88, 0.55]] as const,
};
const BURST = { step: 15, height: 8, radius: 4, profile: [[0, 0], [0.5, 1]] as const };

/** Bulle de parole : rectangle arrondi dont un bord s'étire jusqu'à la pointe. */
export function speechOutline(rect: ScreenRect, tip: Point): Point[] {
  const outline = roundedOutline(rect, CORNER_RADIUS_PX);
  const { left, top, right, bottom } = rect;
  const beyond = [
    { side: 0, by: top - tip.y },
    { side: 1, by: tip.x - right },
    { side: 2, by: tip.y - bottom },
    { side: 3, by: left - tip.x },
  ].reduce((a, b) => (b.by > a.by ? b : a));
  if (beyond.by <= 0) return outline;
  const horizontal = beyond.side % 2 === 0;
  const [low, high, wanted] = horizontal ? [left, right, tip.x] : [top, bottom, tip.y];
  const half = Math.min(TAIL_HALF_WIDTH_PX, (high - low) / 2 - CORNER_RADIUS_PX);
  if (half <= 0) return outline;
  const center = clamp(wanted, low + CORNER_RADIUS_PX + half, high - CORNER_RADIUS_PX - half);
  // Dans le sens du contour : vers la droite en haut, vers le bas à droite, puis l'inverse.
  const forward = beyond.side < 2 ? 1 : -1;
  const edge = [top, right, bottom, left][beyond.side]!;
  const on = (along: number): Point => (horizontal ? { x: along, y: edge } : { x: edge, y: along });
  const after = (beyond.side + 1) * (CORNER_STEPS + 1);
  return [
    ...outline.slice(0, after),
    on(center - forward * half), tip, on(center + forward * half),
    ...outline.slice(after),
  ];
}

function strokeOf({ paint, highlighted }: Pen, width = 1): { color: string; width: number } {
  return { color: highlighted ? paint.ink : paint.border, width: highlighted ? HIGHLIGHT_WIDTH_PX : width };
}

function drawConnector(graphics: Graphics, { arrow }: NoteLayout, { paint }: Pen): void {
  if (!arrow) return;
  const { from, to } = arrow;
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  graphics.moveTo(from.x, from.y).lineTo(to.x, to.y);
  for (const side of [-1, 1]) {
    const a = angle + Math.PI + side * Math.PI / 7;
    graphics.moveTo(to.x, to.y)
      .lineTo(to.x + Math.cos(a) * ARROW_HEAD_PX, to.y + Math.sin(a) * ARROW_HEAD_PX);
  }
  graphics.stroke({ color: paint.ink, width: 1.5 });
}

export const NOTE_SHAPES: Record<NoteShape, NoteShapeSpec> = {
  frame: {
    padding: 8,
    inkText: false,
    draw(graphics, note, pen) {
      drawConnector(graphics, note, pen);
      const { left, top, right, bottom } = note.bubble;
      graphics.roundRect(left, top, right - left, bottom - top, CORNER_RADIUS_PX)
        .fill({ color: pen.paint.fill }).stroke(strokeOf(pen));
    },
  },
  speech: {
    padding: 8,
    inkText: false,
    draw(graphics, note, pen) {
      graphics.poly(flat(speechOutline(note.bubble, note.tip)))
        .fill({ color: pen.paint.fill }).stroke(strokeOf(pen, 1.25));
    },
  },
  cloud: {
    padding: 14,
    inkText: false,
    draw(graphics, { bubble, arrow }, pen) {
      // Des ronds de plus en plus petits vers la pointe.
      for (const [at, radius] of arrow ? [[0.25, 5], [0.6, 3.5], [0.9, 2.2]] as const : []) {
        const { from, to } = arrow!;
        graphics.circle(from.x + at * (to.x - from.x), from.y + at * (to.y - from.y), radius)
          .fill({ color: pen.paint.fill }).stroke(strokeOf(pen, 1.25));
      }
      graphics.poly(flat(bumpyOutline(bubble, CLOUD)))
        .fill({ color: pen.paint.fill }).stroke(strokeOf(pen, 1.25));
    },
  },
  burst: {
    padding: 15,
    inkText: false,
    draw(graphics, note, pen) {
      drawConnector(graphics, note, pen);
      graphics.poly(flat(bumpyOutline(note.bubble, BURST)))
        .fill({ color: pen.paint.fill }).stroke(strokeOf(pen, 1.25));
    },
  },
  text: {
    padding: 4,
    inkText: true,
    draw(graphics, { bubble, arrow }, pen) {
      if (arrow) {
        graphics.moveTo(arrow.from.x, arrow.from.y).lineTo(arrow.to.x, arrow.to.y)
          .stroke({ color: pen.paint.border, width: 1 });
        graphics.circle(arrow.to.x, arrow.to.y, 2).fill({ color: pen.paint.ink });
      }
      const { left, top, right, bottom } = bubble;
      graphics.rect(left, top, right - left, bottom - top).fill({ color: '#FFFFFF', alpha: LABEL_FILL_ALPHA });
      if (pen.highlighted) graphics.stroke(strokeOf(pen));
    },
  },
};

/** Pointe d'une flèche qui prend la hauteur de ses lignes : seule la pointe dépasse les lignes. */
export function tallArrowHead({ left, top, right, bottom }: ScreenRect): { head: number; flare: number } {
  const height = bottom - top;
  return {
    head: Math.min(clamp(height * 0.4, BLOCK_ARROW_HEAD_PX, 40), (right - left) * 0.6),
    flare: Math.min(clamp(height * 0.08, BLOCK_ARROW_FLARE_PX, 10), height / 4),
  };
}

/** Flèche épaisse. Sans vraie fin à l'écran, elle continue : pas de pointe. */
function blockArrow(
  { kind, rect, endX }: EpisodeLayout | ZoneLayout, { head, flare }: { head: number; flare: number },
): Point[] {
  const { left, top, right, bottom } = rect;
  // Pour une zone, les poignées délimitent le corps. À hauteur libre, le cadre inclut la pointe.
  const bodyTop = kind === 'zone' ? top : top + flare;
  const bodyBottom = kind === 'zone' ? bottom : bottom - flare;
  if (endX === null) {
    return [{ x: left, y: bodyTop }, { x: right, y: bodyTop }, { x: right, y: bodyBottom }, { x: left, y: bodyBottom }];
  }
  const neck = right - head;
  return [
    { x: left, y: bodyTop }, { x: neck, y: bodyTop }, { x: neck, y: bodyTop - flare },
    { x: right, y: (top + bottom) / 2 },
    { x: neck, y: bodyBottom + flare }, { x: neck, y: bodyBottom }, { x: left, y: bodyBottom },
  ];
}

/** Trait à mi-hauteur, avec une pointe à chaque vrai bout. */
function traceSpan(graphics: Graphics, { rect, startX, endX }: Pick<EpisodeLayout, 'rect' | 'startX' | 'endX'>): void {
  const y = (rect.top + rect.bottom) / 2;
  const reach = Math.min(ARROW_HEAD_PX, (rect.right - rect.left) / 2);
  graphics.moveTo(rect.left, y).lineTo(rect.right, y);
  for (const [x, inward, real] of [[rect.left, 1, startX], [rect.right, -1, endX]] as const) {
    if (real === null) continue;
    for (const side of [-1, 1]) graphics.moveTo(x, y).lineTo(x + inward * reach, y + side * reach * 0.7);
  }
}

export type EpisodeShape = Exclude<ZoneShape, 'band'>;

export const EPISODE_SHAPES: Record<EpisodeShape, (graphics: Graphics, episode: EpisodeLayout, pen: Pen) => void> = {
  arrow(graphics, episode, pen) {
    const { left, right } = episode.rect;
    const head = Math.min(BLOCK_ARROW_HEAD_PX, (right - left) * 0.6);
    graphics.poly(flat(blockArrow(episode, { head, flare: BLOCK_ARROW_FLARE_PX })))
      .fill({ color: pen.paint.fill, alpha: LABEL_FILL_ALPHA }).stroke(strokeOf(pen, 1.5));
  },
  span(graphics, episode, pen) {
    traceSpan(graphics, episode);
    graphics.stroke({ color: pen.paint.ink, width: pen.highlighted ? 3 : 2 });
  },
};

/** Vrais bords d'une zone, sur toute sa hauteur. */
function traceEnds(graphics: Graphics, { rect, startX, endX }: ZoneLayout): boolean {
  const ends = [startX, endX].filter((x): x is number => x !== null);
  for (const x of ends) graphics.moveTo(x, rect.top).lineTo(x, rect.bottom);
  return ends.length > 0;
}

/** Zones qui prennent la hauteur de leurs lignes. */
export const ZONE_SHAPES: Record<ZoneShape, (graphics: Graphics, zone: ZoneLayout, pen: Pen) => void> = {
  band(graphics, zone, pen) {
    const { left, top, right, bottom } = zone.rect;
    graphics.rect(left, top, right - left, bottom - top).fill({ color: pen.paint.border, alpha: ZONE_FILL_ALPHA });
    if (pen.highlighted) graphics.rect(left, top, right - left, bottom - top).stroke(strokeOf(pen));
    else if (traceEnds(graphics, zone)) graphics.stroke(strokeOf(pen));
  },
  arrow(graphics, zone, pen) {
    graphics.poly(flat(blockArrow(zone, tallArrowHead(zone.rect))))
      .fill({ color: pen.paint.border, alpha: ZONE_FILL_ALPHA }).stroke(strokeOf(pen, 1.5));
  },
  span(graphics, zone, pen) {
    const { left, top, right, bottom } = zone.rect;
    graphics.rect(left, top, right - left, bottom - top)
      .fill({ color: pen.paint.border, alpha: ZONE_FILL_ALPHA / 2 });
    traceEnds(graphics, zone);
    traceSpan(graphics, zone);
    graphics.stroke({ color: pen.paint.ink, width: pen.highlighted ? 3 : 2 });
  },
};

/** Poignées au milieu des bords qui se déplacent : la hauteur se règle comme la largeur. */
export function drawZoneHandles(
  graphics: Graphics, { rect, startX, endX, resizableY }: ZoneLayout | EpisodeLayout, { paint }: Pen,
): void {
  const middle = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
  const points = [
    ...(startX === null ? [] : [{ x: startX, y: middle.y }]),
    ...(endX === null ? [] : [{ x: endX, y: middle.y }]),
    ...(resizableY ? [{ x: middle.x, y: rect.top }, { x: middle.x, y: rect.bottom }] : []),
  ];
  for (const { x, y } of points) {
    graphics.circle(x, y, HANDLE_RADIUS_PX).fill({ color: '#FFFFFF' }).stroke({ color: paint.ink, width: 1.5 });
  }
}

export const paintOf = (layout: { color: keyof typeof ANNOTATION_PAINTS }): AnnotationPaint =>
  ANNOTATION_PAINTS[layout.color];
