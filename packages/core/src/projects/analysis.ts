import { protectSpreadsheetText } from '../exchange/delimited-text';
import { calculateReferenceDuration } from '../statistics';
import { ProjectData, ProjectMember, check, required } from './model';
import { ProjectChronicle, ProjectInterval, projectTime } from './periods';
import { reconcileProject } from './protocol';

export interface ProjectSegment {
  code: string;
  start: number;
  end: number;
  session: number;
}
export interface ProjectMetric {
  onDuration: number;
  onCount: number;
  onPercentage: number;
  perHour: number | null;
}
export interface ProjectRow extends ProjectMember {
  source: ProjectChronicle;
  status: ProjectChronicle['status'] | 'second' | 'unset';
  duration: number;
  codes: string[];
  metrics: Record<string, ProjectMetric>;
  segments: Record<string, ProjectSegment[]>;
  time: (t: number) => number;
  /** Start after that of the reference of its session, in milliseconds. */
  shift: number;
}
export interface ProjectGroup {
  key: string | null;
  name: string | null;
  items: ProjectRow[];
}
export function projectMean(values: (number | null)[]) {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}
export function projectLine(
  groups: ProjectGroup[],
  measure: (row: ProjectRow) => number | null | undefined,
) {
  return groups.flatMap((g) => {
    const values = g.items.flatMap((o) => {
      const value = measure(o);
      return value === undefined ? [] : [{ observationId: o.observationId, value }];
    });
    return values.length
      ? [
          {
            key: g.key,
            size: g.items.length,
            n: values.length,
            values,
            mean: projectMean(values.map((v) => v.value)),
          },
        ]
      : [];
  });
}
const toPeriods = (intervals: ProjectInterval[]) =>
  intervals.map(([a, b]) => ({ start: new Date(a), end: new Date(b) }));
export function projectRate(count: number, duration: number) {
  return duration > 0 ? count / (duration / 3600000) : null;
}

/** Delay between two codings of one session, or null when their clocks cannot match
 * them: no real time, or one was coded another day, from a video for example. */
export function sessionShift(first: ProjectChronicle | undefined, second: ProjectChronicle) {
  if (!first || first.timeZone === null || second.timeZone === null) return null;
  if (first.startMs === null || second.startMs === null) return null;
  const shift = second.startMs - first.startMs;
  return shift < first.elapsed && -shift < second.elapsed ? shift : null;
}

export function projectRows(input: ProjectData, sources: ProjectChronicle[]) {
  const protocol = reconcileProject(input, sources);
  const { data } = protocol;
  const byId = new Map(sources.map((o) => [o.id, o]));
  const parents = new Map(
    protocol.categories.flatMap((c) => c.codes.map((n) => [n.key, c.key] as const)),
  );
  // Persisted links can refer to an absent observable or a converted Parcours.
  // Only the reconciled nodes carry matches that apply to the current rows.
  const active = new Map<string, string>();
  for (const n of protocol.nodes) if (n.link && n.link !== 'apart') active.set(n.key, n.link);
  const resolve = (key: string) => active.get(key) ?? key;
  const rows = data.members.map((member): ProjectRow => {
    const source = required(byId.get(member.observationId));
    const bindings = new Map(member.bindings);
    const codes = source.itemIds.map((id) => resolve(required(bindings.get(id))));
    const metrics: ProjectRow['metrics'] = {};
    const segments: ProjectRow['segments'] = {};
    for (const [, key] of member.bindings) if (key.startsWith('c')) segments[resolve(key)] = [];
    for (const key of codes)
      metrics[key] = { onDuration: 0, onCount: 0, onPercentage: 0, perHour: null };
    const pauses = data.settings.includePauses ? [] : source.pauses;
    const time = projectTime(pauses);
    const duration = calculateReferenceDuration(
      { start: new Date(0), end: new Date(source.elapsed) },
      toPeriods(pauses),
      data.settings.includeSessionGaps ? [] : toPeriods(source.gaps),
    );
    const origins = new Map<ProjectSegment[], number>();
    for (const [index, start, end, session] of source.periods) {
      const code = codes[index];
      const metric = metrics[code];
      check(metric);
      metric.onDuration += time(end) - time(start);
      const list = segments[required(parents.get(code))];
      const last = list[list.length - 1];
      const joins =
        code.startsWith('oc') &&
        last?.code === code &&
        last.end === start &&
        last.session === session;
      // A finer coding counted with a broader observable is one period, not
      // several. The same observable recorded twice still counts twice.
      if (!joins || origins.get(list) === index) metric.onCount++;
      origins.set(list, index);
      if (joins) last.end = end;
      else list.push({ code, start, end, session });
    }
    for (const [code, m] of Object.entries(metrics)) {
      m.perHour = projectRate(m.onCount, duration);
      if (duration > 0 && code.startsWith('oc')) m.onPercentage = (m.onDuration / duration) * 100;
    }
    // Codings of one session are read on the same clock when both have one.
    const first = member.secondOf ? byId.get(member.secondOf) : undefined;
    return {
      ...member,
      shift: sessionShift(first, source) ?? 0,
      source,
      duration,
      time,
      codes,
      metrics,
      segments,
      status:
        source.status !== 'ready'
          ? source.status
          : member.secondOf
          ? 'second'
          : data.groupBy && !member.values[data.groupBy]
          ? 'unset'
          : 'ready',
    };
  });
  return { protocol, rows };
}

export function compareProject(
  snapshot: ReturnType<typeof projectRows>,
  groupBy = snapshot.protocol.data.groupBy,
) {
  const { protocol } = snapshot;
  const criterion = protocol.data.criteria.find((c) => c.id === groupBy);
  check(groupBy === null || criterion);
  const rows = snapshot.rows.map((o) =>
    o.status === 'ready' || o.status === 'unset'
      ? { ...o, status: groupBy && !o.values[groupBy] ? ('unset' as const) : ('ready' as const) }
      : o,
  );
  const counted = rows.filter((o) => o.status === 'ready');
  const unset = rows.filter((o) => o.status === 'unset');
  const groups: ProjectGroup[] = criterion
    ? criterion.values
        .map((v) => ({
          key: v.id,
          name: v.name,
          items: counted.filter((o) => o.values[criterion.id] === v.id),
        }))
        .filter((g) => g.items.length)
    : counted.length
    ? [{ key: null, name: null, items: counted }]
    : [];
  const lines = protocol.categories.flatMap((cat) =>
    cat.codes.flatMap((code) => {
      const rates = projectLine(groups, (o) => o.metrics[code.key]?.perHour);
      if (!rates.length) return [];
      const shares =
        cat.kind === 'continuous'
          ? projectLine(groups, (o) =>
              o.metrics[code.key] && !o.duration ? null : o.metrics[code.key]?.onPercentage,
            )
          : [];
      const means = shares.flatMap((s) => (s.mean === null ? [] : [s.mean]));
      return [
        {
          category: cat.key,
          code: code.key,
          rates,
          shares,
          own: groups.length > 1 && rates.length === 1,
          gap: means.length > 1 ? Math.max(...means) - Math.min(...means) : null,
        },
      ];
    }),
  );
  const own = lines.filter((l) => l.own);
  const shared = lines.filter((l) => !l.own);
  const biggest = shared
    .filter((l) => l.gap !== null)
    .sort((a, b) => required(b.gap) - required(a.gap))
    .slice(0, 5);
  const overview =
    groups.length > 1
      ? biggest
      : shared.filter((l) => l.shares.length && l.shares[0].mean !== null).slice(0, 5);
  const profiles = groups.flatMap((g) => {
    const bands = new Map<
      string,
      { code: string; mean: number | null; observationIds: number[]; pending: boolean }[]
    >();
    const pending = new Set(protocol.pending.map((n) => n.key));
    for (const l of own) {
      const metric = l.shares[0] ?? l.rates[0];
      if (metric.key !== g.key) continue;
      const parts = bands.get(l.category) ?? [];
      parts.push({
        code: l.code,
        mean: metric.mean,
        observationIds: metric.values.map((v) => v.observationId),
        pending: pending.has(l.code),
      });
      bands.set(l.category, parts);
    }
    return bands.size
      ? [{ key: g.key, bands: [...bands].map(([category, parts]) => ({ category, parts })) }]
      : [];
  });
  const uneven = new Set(counted.map((o) => Object.keys(o.segments).sort().join())).size > 1;
  const general = groups.map((g) => ({
    key: g.key,
    count: g.items.length,
    totalDuration: g.items.reduce((a, o) => a + o.duration, 0),
    meanDuration: projectMean(g.items.map((o) => o.duration)),
    totalReadings: g.items.reduce((a, o) => a + o.source.totalReadings, 0),
    readingsPerHour: uneven
      ? null
      : projectMean(g.items.map((o) => projectRate(o.source.totalReadings, o.duration))),
    eventsPerHour: Object.fromEntries(
      protocol.categories
        .filter((c) => c.kind === 'discrete')
        .map((c) => [
          c.key,
          projectMean(
            g.items.map((o) =>
              o.segments[c.key] ? projectRate(o.segments[c.key].length, o.duration) : null,
            ),
          ),
        ]),
    ),
  }));
  return {
    protocol,
    rows,
    groups,
    unset,
    lines,
    own,
    shared,
    biggest,
    overview,
    profiles,
    general,
    uneven,
    smallSample: groups.some((g) => g.items.length < 6),
    collapse: rows.length > 20,
  };
}
export function analyzeProject(data: ProjectData, sources: ProjectChronicle[]) {
  return compareProject(projectRows(data, sources));
}
export type ProjectAnalysis = ReturnType<typeof analyzeProject>;

export function projectTables(a: ProjectAnalysis) {
  const safe = (s: string | null) => (s === null ? null : protectSpreadsheetText(s));
  const names = new Map(a.protocol.nodes.map((n) => [n.key, safe(n.name)]));
  const groups = new Map(a.groups.map((g) => [g.key, safe(g.name)]));
  const table = (lines: ProjectAnalysis['lines']) =>
    lines.flatMap((l) =>
      l.rates.map((g, i) => ({
        group: groups.get(g.key) ?? null,
        category: required(names.get(l.category)),
        observable: required(names.get(l.code)),
        n: g.n,
        size: g.size,
        percentage: l.shares[i]?.mean ?? null,
        perHour: g.mean,
        gap: l.gap,
      })),
    );
  const categoryByCode = new Map(a.protocol.nodes.map((n) => [n.key, n.category]));
  const chronicles = a.groups.flatMap((g) =>
    g.items.flatMap((o) =>
      Object.entries(o.metrics).map(([code, m]) => ({
        group: groups.get(g.key) ?? null,
        chronicle: safe(o.source.name),
        category: required(names.get(required(categoryByCode.get(code)))),
        observable: required(names.get(code)),
        duration: o.duration,
        ...m,
        onPercentage: o.duration && code.startsWith('oc') ? m.onPercentage : null,
      })),
    ),
  );
  return { shared: table(a.shared), own: table(a.own), chronicles };
}
