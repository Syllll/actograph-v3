import type { ProjectMember, ProjectRow } from '@actograph/core';

type Member = Pick<ProjectMember, 'observationId' | 'secondOf'>;

/** Every chronicle of the project, from the counted ones in the order the user chose.
 * Each other observer comes right after its reference. Chronicles that arrived in the
 * project meanwhile keep their place at the end. */
export function wholeOrder(members: Member[], chosen: number[]) {
  const counted = members.filter((m) => !m.secondOf).map((m) => m.observationId);
  const known = new Set(counted);
  const first = [...new Set(chosen)].filter((id) => known.has(id));
  const placed = new Set(first);
  const all = [...first, ...counted.filter((id) => !placed.has(id))].flatMap((id) => [
    id,
    ...members.filter((m) => m.secondOf === id).map((m) => m.observationId),
  ]);
  // A coding whose reference is not in the project is never lost.
  const inside = new Set(all);
  return [...all, ...members.map((m) => m.observationId).filter((id) => !inside.has(id))];
}

type Sortable = Pick<ProjectRow, 'observationId'> & {
  source: Pick<ProjectRow['source'], 'name' | 'startMs' | 'timeZone'>;
};
export const byName = (rows: Sortable[], locale: string) =>
  [...rows]
    .sort((a, b) => a.source.name.localeCompare(b.source.name, locale, { numeric: true }))
    .map((r) => r.observationId);
/** Those without a real time come last, in the order they had. */
export function byStart(rows: Sortable[]) {
  const at = ({ source }: Sortable) =>
    source.startMs === null || source.timeZone === null ? Infinity : source.startMs;
  return [...rows].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b))).map((r) => r.observationId);
}
export function moved(ids: number[], id: number, step: -1 | 1) {
  const from = ids.indexOf(id),
    to = from + step;
  if (from < 0 || to < 0 || to >= ids.length) return ids;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
