import { ProjectChronicle, ProjectInterval } from './periods';
import { ProjectData, required } from './model';
import { separatedSessions } from './sessions';

/** `same`: both hold the same readings. `inside`: all the readings of the source
 * are in the other one. `partial`: at least one whole recording of the source is.
 * `overlap`: other readings, noted during the same period. */
export type ProjectDuplicate = {
  sourceId: number;
  mergedId: number;
  kind: 'same' | 'inside' | 'partial' | 'overlap';
};
/** Chronicles to ask one question about: are they the same session? */
export type ProjectDuplicateGroup = { ids: number[]; readings: 'same' | 'some' | 'different' };

/** Real time spent recording, without the time between sessions. */
function recorded(o: ProjectChronicle): ProjectInterval[] {
  const origin = required(o.startMs);
  const result: ProjectInterval[] = [];
  let from = 0;
  for (const [a, b] of [...o.gaps, [o.elapsed, o.elapsed]]) {
    if (a > from) result.push([origin + from, origin + a]);
    from = b;
  }
  return result;
}
const total = (list: ProjectInterval[]) => list.reduce((n, [a, b]) => n + b - a, 0);
function common(x: ProjectInterval[], y: ProjectInterval[]) {
  let n = 0;
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    n += Math.max(0, Math.min(x[i][1], y[j][1]) - Math.max(x[i][0], y[j][0]));
    if (x[i][1] < y[j][1]) i++;
    else j++;
  }
  return n;
}

/** Counted chronicles that may show the same session, unless the user already said
 * they are different. Either a whole source session is inside a longer recording:
 * calendar timestamps survive overlapping merges, stopwatch sessions can be shifted
 * but keep the spacing of their events. Or both ran at the same time for at least
 * half of the shorter one. This is a question to ask, not proof. */
export function projectDuplicates(data: ProjectData, sources: ProjectChronicle[]) {
  const active = new Set(data.members.filter((m) => !m.secondOf).map((m) => m.observationId));
  const candidates = sources.filter((o) => active.has(o.id) && o.status === 'ready');
  const separated = separatedSessions(data);
  const hits = new Map<string, ProjectDuplicate>();
  const entries = candidates.map((o) => {
    const names = new Map(
      o.items.flatMap((c) => (c.children ?? []).map((x) => [x.id, x.name] as const)),
    );
    const sessions = new Map<number, [number, string][]>();
    for (const [index, start, , session] of o.periods) {
      const events = sessions.get(session) ?? [];
      events.push([start, required(names.get(o.itemIds[index]))]);
      sessions.set(session, events);
    }
    const keys = new Set<string>();
    const sets = [];
    for (const events of sessions.values()) {
      const origin =
        o.timeZone === null
          ? -events.reduce((a, e) => Math.min(a, e[0]), Infinity)
          : required(o.startMs);
      const list = events.map(([t, name]) => origin + t + '/' + name);
      for (const token of list) keys.add(token);
      sets.push(list);
    }
    return { o, keys, sets };
  });
  for (const a of entries)
    for (const b of entries) {
      if (
        a.o.periods.length > b.o.periods.length ||
        (a.o.periods.length === b.o.periods.length && a.o.id >= b.o.id) ||
        (a.o.timeZone === null) !== (b.o.timeZone === null) ||
        separated(a.o.id, b.o.id)
      )
        continue;
      // A stopwatch session of one or two readings fits inside any recording.
      const least = a.o.timeZone === null ? 3 : 1;
      const found = a.sets.filter((list) => list.every((k) => b.keys.has(k)));
      if (!found.some((list) => list.length >= least)) continue;
      const inside = found.length === a.sets.length;
      const same =
        inside &&
        a.o.periods.length === b.o.periods.length &&
        b.sets.every((list) => list.every((k) => a.keys.has(k)));
      hits.set(a.o.id + '/' + b.o.id, {
        sourceId: a.o.id,
        mergedId: b.o.id,
        kind: same ? 'same' : inside ? 'inside' : 'partial',
      });
    }
  const timed = candidates
    .filter((o) => o.timeZone !== null && o.startMs !== null)
    .map((o) => ({ id: o.id, times: recorded(o) }))
    .sort((a, b) => a.id - b.id);
  timed.forEach((a, i) => {
    for (const b of timed.slice(i + 1)) {
      if (hits.has(a.id + '/' + b.id) || hits.has(b.id + '/' + a.id)) continue;
      const both = common(a.times, b.times);
      if (
        both > 0 &&
        both * 2 >= Math.min(total(a.times), total(b.times)) &&
        !separated(a.id, b.id)
      )
        hits.set(a.id + '/' + b.id, { sourceId: a.id, mergedId: b.id, kind: 'overlap' });
    }
  });
  return [...hits.values()];
}

/** The pairs as one question per set of chronicles, whatever links them. */
export function projectDuplicateGroups(pairs: ProjectDuplicate[]): ProjectDuplicateGroup[] {
  const groups = new Map<number, { ids: number[]; kinds: Set<string> }>();
  for (const { sourceId, mergedId, kind } of pairs) {
    const a = groups.get(sourceId) ?? { ids: [sourceId], kinds: new Set<string>() };
    const b = groups.get(mergedId) ?? { ids: [mergedId], kinds: new Set<string>() };
    const group = {
      ids: [...new Set([...a.ids, ...b.ids])].sort((x, y) => x - y),
      kinds: new Set([...a.kinds, ...b.kinds, kind]),
    };
    for (const id of group.ids) groups.set(id, group);
  }
  return [...new Set(groups.values())].map(({ ids, kinds }) => ({
    ids,
    readings:
      kinds.size === 1 && kinds.has('same')
        ? 'same'
        : kinds.size === 1 && kinds.has('overlap')
        ? 'different'
        : 'some',
  }));
}
