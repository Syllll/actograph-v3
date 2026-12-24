/**
 * Aperçu d'un ajustement : ce qui change pendant un glisser, et les formes à
 * dessiner par-dessus la scène. Module pur, sans Pixi.
 */
import { DisplayModeEnum, type AdjustMark, type AdjustSegment } from '@actograph/core';
import type { AdjustTargets, GraphToolHost, ScreenRect } from '../interaction/types';
import { visibleSpan } from './adjust-geometry';

/** Marge d'un masque autour de la forme qu'il cache (lissage des bords). */
const MASK_MARGIN_PX = 1;
/** Trait vertical d'un changement, comme `SeriesLayer`. */
const JOINT_COLOR = 'grey';
const JOINT_WIDTH_PX = 1;

/** Ce que l'on glisse. */
export type AdjustSubject =
  | { kind: 'mark'; mark: AdjustMark }
  | { kind: 'segment'; segment: AdjustSegment };

/** L'ajustement en cours : relevés déplacés (nouvel instant), ou nouvel observable d'un segment. */
export interface AdjustEdit {
  moved: ReadonlyMap<string, number>;
  observable?: { segmentId: string; name: string };
}

/** Un état, `endMs` nul s'il n'est pas dessiné (ouvert). */
export interface PreviewState {
  observableName: string;
  startMs: number;
  endMs: number | null;
}

export interface AdjustPreview {
  categoryId: string;
  /** Marques touchées, telles qu'elles seraient après l'ajustement. */
  marks: AdjustMark[];
  /** États touchés, dans l'ordre du temps. `joined` : l'état suit directement le précédent de la liste. */
  states: Array<{ before: PreviewState; after: PreviewState; joined: boolean }>;
  /** Événement déplacé. */
  event: { observableName: string; fromMs: number; toMs: number } | null;
}

/** Relevés et états dont le dessin change avec `subject`. */
export interface TouchedTargets {
  categoryId: string;
  marks: AdjustMark[];
  segments: AdjustSegment[];
}

export function collectTouched(targets: AdjustTargets, subject: AdjustSubject): TouchedTargets {
  if (subject.kind === 'mark') {
    const { mark } = subject;
    return {
      categoryId: mark.categoryId,
      marks: [mark],
      segments: targets.segments
        .filter((segment) => segment.startMarkId === mark.id || segment.endMarkId === mark.id)
        .sort((a, b) => a.startMs - b.startMs),
    };
  }
  const { segment } = subject;
  const { startMarkId, endMarkId } = segment;
  const previous = startMarkId === null ? undefined
    : targets.segments.find((other) => other.endMarkId === startMarkId);
  const next = endMarkId === null ? undefined
    : targets.segments.find((other) => other.startMarkId === endMarkId);
  return {
    categoryId: segment.categoryId,
    marks: targets.marks.filter((mark) => mark.id === startMarkId || mark.id === endMarkId),
    segments: [previous, segment, next].filter((item): item is AdjustSegment => item !== undefined),
  };
}

export function buildPreview(
  touched: TouchedTargets,
  edit: AdjustEdit,
  openEndMs: number | null,
): AdjustPreview {
  const { moved, observable } = edit;
  const at = (id: string | null, ms: number): number => (id !== null ? moved.get(id) : undefined) ?? ms;
  const changed = observable && touched.segments.find((segment) => segment.id === observable.segmentId);

  const marks = touched.marks.map((mark) => {
    const next = { ...mark, atMs: at(mark.id, mark.atMs) };
    if (!changed) return next;
    if (mark.id === changed.startMarkId || mark.kind === 'end') next.observableName = observable!.name;
    else if (mark.id === changed.endMarkId) next.previousObservableName = observable!.name;
    return next;
  });
  const states = touched.segments.map((segment, index) => {
    const endMs = segment.endMs ?? openEndMs;
    const previous = touched.segments[index - 1];
    return {
      before: { observableName: segment.observableName, startMs: segment.startMs, endMs },
      after: {
        observableName: segment === changed ? observable!.name : segment.observableName,
        startMs: at(segment.startMarkId, segment.startMs),
        endMs: endMs === null ? null : at(segment.endMarkId, endMs),
      },
      joined: !!previous && previous.endMarkId !== null && previous.endMarkId === segment.startMarkId,
    };
  });
  const event = touched.marks.find((mark) => mark.kind === 'event');
  return {
    categoryId: touched.categoryId,
    marks,
    states,
    event: event
      ? { observableName: event.observableName, fromMs: event.atMs, toMs: at(event.id, event.atMs) }
      : null,
  };
}

export interface PreviewShapes {
  /** Rectangles de la couleur du fond, à dessiner en premier. */
  masks: ScreenRect[];
  lines: Array<{ x1: number; y1: number; x2: number; y2: number; color: string; width: number }>;
  /** Blocs de frise. */
  blocks: Array<ScreenRect & { color: string }>;
  dots: Array<{ x: number; y: number; radius: number; color: string }>;
}

export type PreviewHost = Pick<
  GraphToolHost, 'getPlotArea' | 'timeToX' | 'getRowAnchor' | 'getSeriesColor' | 'getSeriesStyle'
>;

function clipRect(rect: ScreenRect, area: ScreenRect): ScreenRect | null {
  const clipped = {
    left: Math.max(rect.left, area.left),
    top: Math.max(rect.top, area.top),
    right: Math.min(rect.right, area.right),
    bottom: Math.min(rect.bottom, area.bottom),
  };
  return clipped.right > clipped.left && clipped.bottom > clipped.top ? clipped : null;
}

/**
 * Formes de l'aperçu en pixels écran. Les masques ne couvrent que ce qui
 * disparaît, pour épargner les arrière-plans et les traits voisins.
 *
 * Sans forme pour un trait vertical ni pour une frise à motifs : la poignée et
 * la bulle de temps suffisent, et le tracé se met à jour au relâchement.
 */
export function computePreviewShapes(preview: AdjustPreview, host: PreviewHost): PreviewShapes {
  const shapes: PreviewShapes = { masks: [], lines: [], blocks: [], dots: [] };
  const area = host.getPlotArea();
  if (!area) return shapes;
  const { categoryId, states, event } = preview;
  const mask = (left: number, top: number, right: number, bottom: number): void => {
    const rect = clipRect({
      left: left - MASK_MARGIN_PX, top: top - MASK_MARGIN_PX,
      right: right + MASK_MARGIN_PX, bottom: bottom + MASK_MARGIN_PX,
    }, area);
    if (rect) shapes.masks.push(rect);
  };
  const rowOf = (name: string) => host.getRowAnchor(categoryId, name);

  if (event) {
    const row = rowOf(event.observableName);
    const fromX = host.timeToX(event.fromMs);
    const toX = host.timeToX(event.toMs);
    if (!row || fromX === null || toX === null || row.displayMode === DisplayModeEnum.VerticalLine) return shapes;
    const radius = host.getSeriesStyle(categoryId, event.observableName).width / 2;
    if (fromX !== toX) mask(fromX - radius, row.y - radius, fromX + radius, row.y + radius);
    if (toX >= area.left && toX <= area.right) {
      shapes.dots.push({ x: toX, y: row.y, radius, color: host.getSeriesColor(categoryId, event.observableName) });
    }
    return shapes;
  }

  const frieze = states.some(({ before }) => rowOf(before.observableName)?.displayMode === DisplayModeEnum.Frieze);
  if (frieze && states.some(({ before }) => !host.getSeriesStyle(categoryId, before.observableName).solid)) {
    return shapes;
  }

  for (const [index, { before, after, joined }] of states.entries()) {
    const beforeRow = rowOf(before.observableName);
    const afterRow = rowOf(after.observableName);
    if (!beforeRow || !afterRow) continue;
    const old = before.endMs === null ? null : visibleSpan(before.startMs, before.endMs, host, area);
    const next = after.endMs === null ? null : visibleSpan(after.startMs, after.endMs, host, area);

    const halfWidth = host.getSeriesStyle(categoryId, before.observableName).width / 2;
    const top = frieze ? beforeRow.top : beforeRow.y - halfWidth;
    const bottom = frieze ? beforeRow.bottom : beforeRow.y + halfWidth;
    if (old && next && beforeRow.y === afterRow.y) {
      if (next.left > old.left) mask(old.left, top, Math.min(next.left, old.right), bottom);
      if (next.right < old.right) mask(Math.max(next.right, old.left), top, old.right, bottom);
    } else if (old) {
      mask(old.left, top, old.right, bottom);
    }

    const color = host.getSeriesColor(categoryId, after.observableName);
    if (next && frieze) {
      const rect = clipRect({ ...next, top: afterRow.top, bottom: afterRow.bottom }, area);
      if (rect) shapes.blocks.push({ ...rect, color });
    } else if (next && afterRow.y >= area.top && afterRow.y <= area.bottom) {
      shapes.lines.push({
        x1: next.left, y1: afterRow.y, x2: next.right, y2: afterRow.y, color,
        width: host.getSeriesStyle(categoryId, after.observableName).width,
      });
    }

    if (frieze || !joined) continue;
    const previous = states[index - 1]!;
    const previousBefore = rowOf(previous.before.observableName);
    const previousAfter = rowOf(previous.after.observableName);
    if (!previousBefore || !previousAfter) continue;
    const oldX = host.timeToX(before.startMs);
    const nextX = host.timeToX(after.startMs);
    if (oldX !== null && (oldX !== nextX || previousBefore.y !== previousAfter.y || beforeRow.y !== afterRow.y)) {
      mask(oldX - JOINT_WIDTH_PX, Math.min(previousBefore.y, beforeRow.y),
        oldX + JOINT_WIDTH_PX, Math.max(previousBefore.y, beforeRow.y));
    }
    if (nextX !== null && nextX >= area.left && nextX <= area.right) {
      const from = Math.max(Math.min(previousAfter.y, afterRow.y), area.top);
      const to = Math.min(Math.max(previousAfter.y, afterRow.y), area.bottom);
      if (to > from) {
        shapes.lines.push({ x1: nextX, y1: from, x2: nextX, y2: to, color: JOINT_COLOR, width: JOINT_WIDTH_PX });
      }
    }
  }
  return shapes;
}
