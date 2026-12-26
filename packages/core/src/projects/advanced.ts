import {
  ProjectAnalysis,
  ProjectRow,
  ProjectSegment,
  projectLine,
  projectRate,
  projectMean,
} from './analysis';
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
) {
  const cat = category(a, key);
  const codes = new Set(cat.codes.map((n) => n.key));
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
      // The five minutes are counted time: pauses left out do not use them up.
      const counted = (from: number, delay: number) => {
        if (!Number.isFinite(delay)) return null;
        const length = o.time(from + delay) - o.time(from);
        return length <= 300000 ? length : null;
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
          const delay = (next.get(prev.code) ?? Infinity) - s.start;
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
            direct: following === prev.code,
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

export function projectAfter(a: ProjectAnalysis, key: string, after: string) {
  const cat = category(a, key);
  check(cat.codes.some((n) => n.key === after));
  const counts = new Map<ProjectRow, { total: number; hits: Map<string, number> }>();
  for (const g of a.groups)
    for (const o of g.items) {
      if (!o.metrics[after]) continue;
      const list = o.segments[key],
        hits = new Map<string, number>();
      let total = 0;
      list.forEach((s, i) => {
        const next = list[i + 1];
        if (s.code === after && adjacent(s, next)) {
          total++;
          hits.set(next.code, (hits.get(next.code) ?? 0) + 1);
        }
      });
      counts.set(o, { total, hits });
    }
  return cat.codes
    .filter((n) => n.key !== after)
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

export function projectConditional(a: ProjectAnalysis, key: string, condition: string) {
  const cat = category(a, key);
  const from = a.protocol.categories.find(
    (c) => c.kind === 'continuous' && c.key !== key && c.codes.some((n) => n.key === condition),
  );
  check(from);
  const results = new Map<ProjectRow, Map<string, number>>();
  for (const group of a.groups)
    for (const o of group.items) {
      if (!o.metrics[condition] || !o.segments[key]) continue;
      const windows = o.segments[from.key].filter((s) => s.code === condition);
      const span = windows.reduce((t, w) => t + o.time(w.end) - o.time(w.start), 0);
      const sums = new Map<string, number>();
      let i = 0;
      for (const s of o.segments[key]) {
        while (i < windows.length && windows[i].end <= s.start) i++;
        for (let j = i; j < windows.length && windows[j].start < s.end; j++) {
          const w = windows[j];
          const d = o.time(Math.min(s.end, w.end)) - o.time(Math.max(s.start, w.start));
          sums.set(s.code, (sums.get(s.code) ?? 0) + d);
        }
      }
      if (span)
        results.set(
          o,
          new Map(
            cat.codes
              .filter((c) => o.metrics[c.key])
              .map((c) => [c.key, ((sums.get(c.key) ?? 0) / span) * 100]),
          ),
        );
    }
  return cat.codes
    .map(({ key: code }) => ({
      code,
      groups: projectLine(a.groups, (o) => results.get(o)?.get(code)),
    }))
    .filter((l) => l.groups.length);
}
