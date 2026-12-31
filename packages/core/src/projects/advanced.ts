import {
  ProjectAnalysis,
  ProjectRow,
  ProjectSegment,
  projectLine,
  projectRate,
  projectMean,
} from './analysis';
import { projectConditions } from './conditions';
import { check } from './model';

function category(a: ProjectAnalysis, key: string) {
  const c = a.protocol.categories.find((c) => c.key === key);
  check(c && c.kind === 'continuous');
  return c;
}
const adjacent = (s: ProjectSegment, t: ProjectSegment | undefined) =>
  !!t && s.end === t.start && s.session === t.session;
function median(list: number[]) {
  const sorted = list.sort((a, b) => a - b);
  return list.length ? (sorted[(list.length - 1) >> 1] + sorted[list.length >> 1]) / 2 : null;
}
export function projectInterruptions(
  a: ProjectAnalysis,
  key: string,
  cutBy: string,
  tracked: string[],
  /** A return later than this is not measured, in milliseconds of counted time. */
  within = 300000,
) {
  const cat = category(a, key);
  const codes = new Set(cat.codes.map((n) => n.key));
  check(within > 0);
  check(
    tracked.length && !tracked.includes(cutBy) && [cutBy, ...tracked].every((c) => codes.has(c)),
  );
  const focus = new Set(tracked);
  const details = a.groups.flatMap((g) =>
    g.items.flatMap((o) => {
      if (![cutBy, ...tracked].every((c) => o.metrics[c])) return [];
      const list = o.segments[key];
      let longest = 0,
        run = 0;
      const events = Object.values(o.segments)
        .flatMap((list) => (list[0]?.code.startsWith('od') ? list : []))
        .sort((a, b) => a.start - b.start);
      let eventIndex = events.length - 1;
      const cuts: {
        start: number;
        was: string;
        origin: string | null;
        length: number;
        back: number | null;
        next: string | null;
        direct: boolean;
      }[] = [];
      const next = new Map<string, number>();
      // The delay is counted time: pauses left out do not use it up.
      const counted = (from: number, delay: number) => {
        if (!Number.isFinite(delay)) return null;
        const length = o.time(from + delay) - o.time(from);
        return length <= within ? length : null;
      };
      for (let i = list.length - 1; i >= 0; i--) {
        const s = list[i],
          prev = list[i - 1],
          after = list[i + 1];
        if (!adjacent(s, after)) {
          next.clear();
          run = 0;
        }
        run = focus.has(s.code) ? run + o.time(s.end) - o.time(s.start) : 0;
        longest = Math.max(longest, run);
        if (s.code === cutBy && prev && focus.has(prev.code) && adjacent(prev, s)) {
          // Several initial states count as one: the first of them to come back.
          const delay = Math.min(...tracked.map((c) => next.get(c) ?? Infinity)) - s.start;
          const following = adjacent(s, after) ? after.code : null;
          while (
            eventIndex >= 0 &&
            (events[eventIndex].start > s.start + 10000 || events[eventIndex].session > s.session)
          )
            eventIndex--;
          const event = events[eventIndex];
          cuts.push({
            origin:
              event && event.start >= s.start - 10000 && event.session === s.session
                ? event.code
                : null,
            start: s.start,
            was: prev.code,
            length: o.time(s.end) - o.time(s.start),
            back: counted(s.start, delay),
            next: following,
            direct: following !== null && focus.has(following),
          });
        }
        next.set(s.code, s.start);
      }
      const backs = cuts.flatMap((s) => (s.back === null ? [] : [s.back]));
      return [
        {
          observationId: o.observationId,
          cuts: cuts.reverse(),
          lost: cuts.length - backs.length,
          rate: projectRate(cuts.length, o.duration),
          back: median(backs),
          longest,
        },
      ];
    }),
  );
  const map = new Map(details.map((d) => [d.observationId, d]));
  const line = (k: 'rate' | 'back' | 'longest') =>
    projectLine(a.groups, (o) => map.get(o.observationId)?.[k]);
  return {
    details,
    lost: details.reduce((s, d) => s + d.lost, 0),
    rate: line('rate'),
    back: line('back'),
    longest: line('longest'),
  };
}

/** What comes right after a state, or after several states taken as one. */
export function projectAfter(a: ProjectAnalysis, key: string, after: string | string[]) {
  const cat = category(a, key);
  const from = new Set(typeof after === 'string' ? [after] : after);
  check(from.size && [...from].every((c) => cat.codes.some((n) => n.key === c)));
  const counts = new Map<ProjectRow, { total: number; hits: Map<string, number> }>();
  for (const g of a.groups)
    for (const o of g.items) {
      if (![...from].every((c) => o.metrics[c])) continue;
      const list = o.segments[key],
        hits = new Map<string, number>();
      let total = 0;
      list.forEach((s, i) => {
        const next = list[i + 1];
        if (from.has(s.code) && adjacent(s, next) && !from.has(next.code)) {
          total++;
          hits.set(next.code, (hits.get(next.code) ?? 0) + 1);
        }
      });
      counts.set(o, { total, hits });
    }
  return cat.codes
    .filter((n) => !from.has(n.key))
    .map(({ key: code }) => ({
      code,
      groups: a.groups.flatMap((g) => {
        const values = g.items.flatMap((o) => {
          const c = counts.get(o);
          if (!o.metrics[code] || !c) return [];
          const hits = c.hits.get(code) ?? 0;
          return [
            {
              observationId: o.observationId,
              total: c.total,
              hits,
              value: c.total ? hits / c.total : null,
            },
          ];
        });
        const total = values.reduce((s, v) => s + v.total, 0),
          hits = values.reduce((s, v) => s + v.hits, 0);
        return values.length
          ? [
              {
                key: g.key,
                values,
                hits,
                total,
                mean: projectMean(values.map((v) => v.value)),
                pooled: total ? hits / total : null,
              },
            ]
          : [];
      }),
    }))
    .filter((l) => l.groups.length);
}

/** Shares of a continuous category while one observable is going on. */
export function projectConditional(a: ProjectAnalysis, key: string, condition: string) {
  category(a, key);
  return projectConditions(a, key, [{ code: condition, on: true }]).lines.map((l) => ({
    code: l.code,
    groups: l.shares,
  }));
}
