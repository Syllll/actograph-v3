import { ProjectAnalysis, ProjectRow, projectLine, projectRate } from './analysis';
import { check } from './model';
import { ProjectInterval } from './periods';

/** An observable that is going on (`on`), or that is not. */
export interface ProjectCondition {
  code: string;
  on: boolean;
}
type Interval = ProjectInterval;

/** Sorted, without overlap nor empty interval. */
function union(list: Interval[]) {
  const result: Interval[] = [];
  for (const [start, end] of [...list].sort((a, b) => a[0] - b[0])) {
    if (start >= end) continue;
    const last = result[result.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else result.push([start, end]);
  }
  return result;
}
function intersect(x: Interval[], y: Interval[]) {
  const result: Interval[] = [];
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    const start = Math.max(x[i][0], y[j][0]);
    const end = Math.min(x[i][1], y[j][1]);
    if (start < end) result.push([start, end]);
    if (x[i][1] < y[j][1]) i++;
    else j++;
  }
  return result;
}
function outside(list: Interval[], end: number) {
  const result: Interval[] = [];
  let from = 0;
  for (const [a, b] of list) {
    if (from < a) result.push([from, a]);
    from = Math.max(from, b);
  }
  if (from < end) result.push([from, end]);
  return result;
}

interface Episode {
  code: string;
  start: number;
  end: number;
}
/** Activations of a category, counted as in the table of the category. */
function episodes(row: ProjectRow, codes: Set<string>) {
  const result: Episode[] = [];
  let origin = -1;
  let session = -1;
  for (const [index, start, end, at] of row.source.periods) {
    const code = row.codes[index];
    if (!codes.has(code)) continue;
    const last = result[result.length - 1];
    // A finer coding counted with a broader observable is one activation.
    if (
      code.startsWith('oc') &&
      last?.code === code &&
      last.end === start &&
      session === at &&
      origin !== index
    )
      last.end = end;
    else result.push({ code, start, end });
    origin = index;
    session = at;
  }
  return result;
}

function measure(
  row: ProjectRow,
  target: Set<string>,
  parents: Map<string, string>,
  conditions: ProjectCondition[],
  operator: 'and' | 'or',
  includeSessionGaps: boolean,
) {
  const { elapsed, gaps } = row.source;
  const sets = conditions.map(({ code, on }) => {
    const going = union(
      row.segments[parents.get(code) ?? '']
        .filter((s) => s.code === code)
        .map((s): Interval => [s.start, s.end]),
    );
    return on ? going : outside(going, elapsed);
  });
  const windows = operator === 'or' ? union(sets.flat()) : sets.reduce(intersect);
  // No state lasts between two sessions: only the reference time changes.
  const counted = includeSessionGaps ? windows : intersect(windows, outside(union(gaps), elapsed));
  const time = (list: Interval[]) => list.reduce((s, [a, b]) => s + row.time(b) - row.time(a), 0);
  const span = time(counted);
  const durations = new Map<string, number>();
  const counts = new Map<string, number>();
  // Nothing follows the last readings of a session: they belong to the time that ends with them.
  const closing = new Set([elapsed, ...gaps.map(([start]) => start)]);
  let first = 0;
  for (const { code, start, end } of episodes(row, target)) {
    while (first < windows.length && windows[first][1] < start) first++;
    let hit = false;
    for (let i = first; i < windows.length && windows[i][0] <= end; i++) {
      const [a, b] = windows[i];
      if (code.startsWith('od')) {
        hit ||= closing.has(start) ? start > a && start <= b : start >= a && start < b;
        continue;
      }
      const from = Math.max(a, start);
      const to = Math.min(b, end);
      if (from >= to) continue;
      hit = true;
      durations.set(code, (durations.get(code) ?? 0) + row.time(to) - row.time(from));
    }
    if (hit) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return { span, durations, counts };
}

/** What happens in a category while conditions hold, chronicle by chronicle, then the
 * mean of each group. Same results as the conditional statistics of a chronicle.
 * Left out: a protocol without one of these observables, and a chronicle where the
 * conditions never hold. */
export function projectConditions(
  a: ProjectAnalysis,
  key: string,
  conditions: ProjectCondition[],
  operator: 'and' | 'or' = 'and',
) {
  const category = a.protocol.categories.find((c) => c.key === key);
  check(category && conditions.length && conditions.length <= 20);
  const parents = new Map(
    a.protocol.categories
      .filter((c) => c.kind === 'continuous' && c.key !== key)
      .flatMap((c) => c.codes.map((n) => [n.key, c.key] as const)),
  );
  check(conditions.every((c) => parents.has(c.code)));
  const target = new Set(category.codes.map((n) => n.key));
  const results = new Map<number, ReturnType<typeof measure>>();
  // Conditions that never hold are a time of zero, not a missing one.
  const spans = new Map<number, number>();
  for (const row of a.groups.flatMap((g) => g.items)) {
    if (!row.segments[key] || !conditions.every((c) => row.metrics[c.code])) continue;
    const result = measure(
      row,
      target,
      parents,
      conditions,
      operator,
      a.protocol.data.settings.includeSessionGaps,
    );
    spans.set(row.observationId, result.span);
    if (result.span) results.set(row.observationId, result);
  }
  const line = (get: (r: ReturnType<typeof measure>, row: ProjectRow) => number | null) =>
    projectLine(a.groups, (row) => {
      const result = results.get(row.observationId);
      return result && get(result, row);
    });
  const continuous = category.kind === 'continuous';
  const lines = category.codes.flatMap(({ key: code }) => {
    const of = (get: (r: ReturnType<typeof measure>) => number | null) =>
      line((r, row) => (row.metrics[code] ? get(r) : (undefined as never)));
    const count = (r: ReturnType<typeof measure>) => r.counts.get(code) ?? 0;
    const duration = (r: ReturnType<typeof measure>) => r.durations.get(code) ?? 0;
    const counts = of(count);
    if (!counts.length) return [];
    return [
      {
        code,
        shares: continuous ? of((r) => (duration(r) / r.span) * 100) : [],
        durations: continuous ? of(duration) : [],
        counts,
        rates: of((r) => projectRate(count(r), r.span)),
      },
    ];
  });
  return {
    /** Chronicles where the conditions hold at least once. */
    n: results.size,
    /** Time during which they hold, in milliseconds and in percent of the observed time.
     * Zero where they never do. */
    spans: projectLine(a.groups, (row) => spans.get(row.observationId)),
    spanShares: projectLine(a.groups, (row) => {
      const span = spans.get(row.observationId);
      if (span === undefined) return undefined;
      return row.duration ? (span / row.duration) * 100 : null;
    }),
    lines,
  };
}
export type ProjectConditional = ReturnType<typeof projectConditions>;
