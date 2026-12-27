import { ProjectChronicle } from './periods';
import { ProjectData, required } from './model';

/** `same`: both hold the same readings. `inside`: all the readings of the source
 * are in the other one. `partial`: at least one whole recording of the source is. */
export type ProjectDuplicate = {
  sourceId: number;
  mergedId: number;
  kind: 'same' | 'inside' | 'partial';
};
export type ProjectDuplicateGroup =
  | { kind: 'same'; ids: number[] }
  | { kind: 'inside'; into: number; ids: number[]; partial: number[] };

/** Look for a whole source session inside a longer recording. Calendar
 * timestamps survive overlapping merges. Stopwatch sessions can be shifted
 * but keep the spacing of their events. This is a warning, not proof. */
export function projectDuplicates(data: ProjectData, sources: ProjectChronicle[]) {
  const active = new Set(data.members.filter((m) => !m.secondOf).map((m) => m.observationId));
  const candidates = sources.filter((o) => active.has(o.id) && o.status === 'ready');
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
        (a.o.timeZone === null) !== (b.o.timeZone === null)
      )
        continue;
      // A stopwatch session of one or two readings fits inside any recording.
      const least = a.o.timeZone === null ? 3 : 1;
      const found = a.sets.filter((list) => list.every((k) => b.keys.has(k)));
      if (!found.some((list) => list.length >= least)) continue;
      const inside = found.length === a.sets.length;
      const same = inside && b.sets.every((list) => list.every((k) => a.keys.has(k)));
      hits.set(a.o.id + '/' + b.o.id, {
        sourceId: a.o.id,
        mergedId: b.o.id,
        kind: same ? 'same' : inside ? 'inside' : 'partial',
      });
    }
  return [...hits.values()];
}

/** The pairs as a person reads them: each set of identical chronicles once, then
 * each chronicle that holds the readings of others. */
export function projectDuplicateGroups(pairs: ProjectDuplicate[]): ProjectDuplicateGroup[] {
  const copies = new Map<number, number[]>();
  for (const { sourceId: a, mergedId: b, kind } of pairs) {
    if (kind !== 'same') continue;
    const ids = [...new Set([...(copies.get(a) ?? [a]), ...(copies.get(b) ?? [b])])];
    for (const id of ids) copies.set(id, ids);
  }
  const groups: ProjectDuplicateGroup[] = [...new Set(copies.values())].map((ids) => ({
    kind: 'same',
    ids,
  }));
  const holders = new Map<number, Extract<ProjectDuplicateGroup, { kind: 'inside' }>>();
  for (const { sourceId, mergedId, kind } of pairs) {
    if (kind === 'same') continue;
    // Copies of the holder are already listed together.
    const into = copies.get(mergedId)?.[0] ?? mergedId;
    const holder = holders.get(into) ?? { kind: 'inside', into, ids: [], partial: [] };
    holders.set(into, holder);
    if (holder.ids.includes(sourceId)) continue;
    holder.ids.push(sourceId);
    if (kind === 'partial') holder.partial.push(sourceId);
  }
  return [...groups, ...holders.values()];
}
