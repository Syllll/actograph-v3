import {
  isCategoryVisible,
  isAnnotationHidden,
  readAnnotations,
  ReadingTypeEnum,
} from '@actograph/core';
import { McpToolError } from '../../contracts/errors';
import type { ChronicleView } from '../read/chronicle-view';
import { isComment } from '../read/chronicle-view';
import { describeClock, formatTime, parsePeriodBound } from '../read/times';
import { DEFAULT_HEIGHT, DEFAULT_WIDTH, RenderLimits } from './limits';
import type { RowCount } from '../read/readings-store';
import type { RenderResult } from './worker/protocol';

export interface GraphRequest {
  from?: string;
  to?: string;
  width?: number;
  height?: number;
  legend?: boolean;
  format?: 'png' | 'svg' | 'both';
  deliver?: 'inline' | 'file';
}

/** À partir d'un compte, avant de lire la chronique. */
export function assertDrawable(
  id: string,
  { rows }: RowCount,
  { maxReadings }: Pick<RenderLimits, 'maxReadings'>,
): void {
  if (rows <= maxReadings) return;
  throw new McpToolError(
    'LIMIT_REACHED',
    `${id} has ${rows} rows (readings and session markers); graphs are drawn here for at most ${maxReadings}, whatever the period. Use get_statistics, or tell the user to export the graph from ActoGraph itself.`,
  );
}

/** Vérifie la demande contre la chronique et les plafonds de la porte. */
export function readGraphRequest(
  view: ChronicleView,
  request: GraphRequest,
  { maxSide }: Pick<RenderLimits, 'maxSide'>,
) {
  const {
    width = DEFAULT_WIDTH,
    height = DEFAULT_HEIGHT,
    legend = true,
  } = request;
  if (width > maxSide || height > maxSide) {
    throw new McpToolError(
      'LIMIT_REACHED',
      `"width" and "height" are limited to ${maxSide} pixels on this connection.`,
      { field: width > maxSide ? 'width' : 'height' },
    );
  }
  if (!view.bounds || view.bounds.endMs <= view.bounds.startMs) {
    throw new McpToolError(
      'NOTHING_TO_DRAW',
      `${view.id} has no period to draw: a graph needs readings at two different times at least. Call get_chronicle to see what it contains.`,
    );
  }
  return { width, height, legend, period: readPeriod(view, request) };
}

function readPeriod(
  { id, clock, bounds }: ChronicleView,
  { from, to }: GraphRequest,
): { start: Date; end: Date } | undefined {
  if (!bounds || (from === undefined && to === undefined)) return undefined;
  const { startMs, endMs } = bounds;
  const start =
    from === undefined
      ? new Date(startMs)
      : parsePeriodBound(from, clock, 'from');
  const end =
    to === undefined ? new Date(endMs) : parsePeriodBound(to, clock, 'to');
  if (from !== undefined && to !== undefined && start >= end) {
    throw new McpToolError('INVALID_PERIOD', '"from" must be before "to".', {
      field: 'from',
    });
  }
  // Le moteur montrerait toute la chronique, sans le dire.
  if (start.getTime() >= endMs || end.getTime() <= startMs) {
    throw new McpToolError(
      'PERIOD_OUTSIDE_SESSION',
      `The period from/to does not overlap the session of ${id}, which runs from ${formatTime(
        startMs,
        clock,
      )} to ${formatTime(endMs, clock)}.`,
      { field: from === undefined ? 'to' : 'from' },
    );
  }
  return { start, end };
}

/** Le tout tient dans la place laissée autour d'un SVG (`ENVELOPE_BYTES`). */
const MAX_NAMES = 30;
const cut = (name: string) =>
  name.length > 60 ? `${name.slice(0, 60)}…` : name;

/** Ce que montre l'image, pour que l'IA n'ait pas à le deviner. */
export function describeGraph(
  view: ChronicleView,
  { width, height, period, png }: RenderResult,
  { legend, asked }: { legend: boolean; asked: boolean },
): Record<string, unknown> {
  const { clock, bounds, chronicle, categories, scoped } = view;
  const span = (startMs: number, endMs: number) => ({
    from: formatTime(startMs, clock),
    to: formatTime(endMs, clock),
  });
  const whole =
    !period ||
    !bounds ||
    (period.startMs <= bounds.startMs && period.endMs >= bounds.endMs);
  const data = scoped.filter(
    (reading) => reading.type === ReadingTypeEnum.DATA && !isComment(reading),
  );
  const shown = data.filter(({ dateTime }) => {
    const ms = dateTime.getTime();
    return !period || (ms >= period.startMs && ms <= period.endMs);
  });
  const annotations = readAnnotations(chronicle.meta);
  const masked = annotations.items.filter(isAnnotationHidden).length;
  const named = (visible: boolean) =>
    categories
      .filter(({ item }) => isCategoryVisible(item) === visible)
      .map(({ name }) => cut(name));
  const visible = named(true);
  const hidden = named(false);

  return {
    id: view.id,
    name: cut(chronicle.name),
    ...describeClock(clock),
    period: period && {
      ...span(period.startMs, period.endMs),
      wholeSession: whole,
    },
    ...(!whole &&
      bounds && {
        session: span(bounds.startMs, bounds.endMs),
        ...(!asked && {
          periodNote:
            'The user saved this zoom in the chronicle, and the graph follows it as the application does. To see everything, send "from" and "to" equal to "session".',
        }),
      }),
    readings: { shown: shown.length, inSession: data.length },
    categories: visible.slice(0, MAX_NAMES),
    ...(visible.length > MAX_NAMES && { categoryCount: visible.length }),
    ...(hidden.length && {
      hiddenCategories: hidden.slice(0, MAX_NAMES),
    }),
    ...(annotations.items.length && {
      annotations: {
        count: annotations.items.length,
        shown: annotations.visible,
        ...(masked && { hidden: masked }),
      },
    }),
    legend,
    image: {
      width: png?.width ?? width,
      height: png?.height ?? height,
      ...(png &&
        png.width < width && {
          reducedFrom: { width, height },
        }),
    },
  };
}
