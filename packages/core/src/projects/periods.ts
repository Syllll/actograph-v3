import { ObservationModeEnum, ProtocolItemActionEnum, ReadingTypeEnum as R } from '../enums';
import { IReading, IProtocolItem, IPeriod } from '../types';
import {
  calculatePausePeriods,
  scopeReadingsForStatistics,
  visitCategoryPeriods,
  selectCategoryBoundaryReadings,
  splitCategoryObservables,
} from '../statistics';
import { calculateSessionGaps } from '../utils/reading-sessions';
import { hasMissingStopReading } from '../utils/reading-recording-state';
import { getCalendarDateParts, getObservationTimeZone } from '../utils/observation-time-zone';
import { readChronicleFacts, resolveChronicleType } from '../chronicle-types';
import { ProjectSource } from './model';

export type ProjectInterval = [start: number, end: number];
export type ProjectPeriod = [index: number, start: number, end: number, session: number];
export interface ProjectChronicle extends ProjectSource {
  status: 'ready' | 'unfinished' | 'empty' | 'parcours';
  startMs: number | null;
  timeZone: string | null;
  elapsed: number;
  totalReadings: number;
  pauses: ProjectInterval[];
  gaps: ProjectInterval[];
  itemIds: string[];
  periods: ProjectPeriod[];
  mode?: ObservationModeEnum | null;
  /** Settings of its own graph, as stored in the chronicle. */
  graphMeta?: Record<string, unknown>;
}
export interface ProjectObservation {
  id: number;
  name: string;
  items: IProtocolItem[];
  mode?: ObservationModeEnum | null;
  videoPath?: string | null;
  meta?: Record<string, unknown> | null;
}

export function projectSource(o: ProjectObservation): ProjectSource {
  return {
    id: o.id,
    name: o.name,
    parcours: resolveChronicleType(o) === 'parcours',
    items: o.items.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      action: c.action,
      meta: c.meta,
      graphPreferences: c.graphPreferences,
      children: (c.children ?? []).map((x) => ({
        id: x.id,
        type: x.type,
        name: x.name,
        meta: x.meta?.role === 'stateEnd' ? { role: 'stateEnd' } : undefined,
        graphPreferences: x.graphPreferences,
      })),
    })),
  };
}

const GRAPH_META = [
  'annotations',
  'categoryGroups',
  'endRequired',
  'entryMode',
  'timeDisplayFormat',
  'timeZone',
];
function graphMeta(meta: ProjectObservation['meta']) {
  return Object.fromEntries(
    Object.entries(meta ?? {}).filter(([k]) => k.startsWith('graph') || GRAPH_META.includes(k)),
  );
}

/** One sorted boundary list per category, including explicit ends and STOP.
 * Preserve zero-length activations and the order of simultaneous readings. */
export function prepareProjectChronicle(
  o: ProjectObservation,
  readings: IReading[],
): ProjectChronicle {
  const source = projectSource(o);
  const {
    scopedReadings: rows,
    observationStart: start,
    observationEnd: end,
  } = scopeReadingsForStatistics(readings);
  const t0 = start?.getTime() ?? 0;
  const relative = (p: IPeriod): ProjectInterval => [+p.start - t0, +p.end - t0];
  const empty = !rows.some((r) => r.type === R.DATA && !r.name?.startsWith('#'));
  const unfinished = hasMissingStopReading(readings);
  const result: ProjectChronicle = {
    ...source,
    startMs: start?.getTime() ?? null,
    timeZone:
      readChronicleFacts(o).timeBasis === 'chronometer'
        ? null
        : getObservationTimeZone(o.meta) ?? '',
    status: source.parcours ? 'parcours' : empty ? 'empty' : unfinished ? 'unfinished' : 'ready',
    elapsed: end ? +end - t0 : 0,
    totalReadings: rows.length,
    pauses: calculatePausePeriods(rows).map(relative),
    gaps: calculateSessionGaps(rows).map(relative),
    itemIds: [],
    periods: [],
    mode: o.mode,
    graphMeta: graphMeta(o.meta),
  };
  if (!end || source.parcours) return result;
  for (const category of source.items) {
    const { stateObservables, terminatorNames, stateEndName } = splitCategoryObservables(category);
    if (!stateObservables.length) continue;
    const indexes = new Map(stateObservables.map((i) => [i.name, result.itemIds.push(i.id) - 1]));
    const boundaries = selectCategoryBoundaryReadings(rows, terminatorNames, stateEndName);
    visitCategoryPeriods(boundaries, end, (r, until, session) => {
      const index = indexes.get(r.name ?? '');
      if (index === undefined) return;
      const a = +r.dateTime - t0;
      const b = category.action === ProtocolItemActionEnum.Discrete ? a : +until - t0;
      result.periods.push([index, a, b, session]);
    });
  }
  return result;
}

/** Civil milliseconds since midnight of the first day. Do not wrap at midnight. */
export function projectClock(o: ProjectChronicle, elapsed = 0) {
  if (o.timeZone === null || o.startMs === null) return null;
  const civil = (t: number) => {
    const p = getCalendarDateParts(new Date(t), o.timeZone ?? undefined);
    const d = new Date(0);
    d.setUTCFullYear(p.year, p.month - 1, p.day);
    return +d + ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 + p.millisecond;
  };
  return civil(o.startMs + elapsed) - Math.floor(civil(o.startMs) / 86400000) * 86400000;
}

/** Prefix sums allow pause-aware measurements without scanning every pause per state. */
export function projectTime(intervals: ProjectInterval[]) {
  const sums = [0];
  for (const [a, b] of intervals) sums.push(sums[sums.length - 1] + b - a);
  return (t: number) => {
    let lo = 0,
      hi = intervals.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (intervals[mid][1] <= t) lo = mid + 1;
      else hi = mid;
    }
    return t - sums[lo] - (lo < intervals.length ? Math.max(0, t - intervals[lo][0]) : 0);
  };
}
