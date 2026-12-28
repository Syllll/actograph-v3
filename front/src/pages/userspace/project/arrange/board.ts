import {
  emptyArrangement,
  nextBox,
  projectName,
  samePeriod,
  type ArrangeProposal,
  type ArrangeWords,
  type Arrangement,
  type Project,
  type ProjectCandidate,
  type ProjectEdit,
} from '@actograph/core';

/** Above this number, the groups become a list where each one opens. */
export const SIDE_BY_SIDE = 4;
export const MAX_CHRONICLES = 300;

const copy = (a: Arrangement): Arrangement => ({
  ...a,
  boxes: [...a.boxes],
  place: { ...a.place },
  second: { ...a.second },
  counted: { ...a.counted },
  apart: [...a.apart],
});
/** The other observers of a counted chronicle. */
export const followers = (a: Arrangement, id: number) =>
  Object.keys(a.second)
    .map(Number)
    .filter((k) => a.second[k] === id);
export const inBox = (a: Arrangement, box: string) =>
  Object.keys(a.place)
    .map(Number)
    .filter((id) => a.place[id] === box);

/** Each gesture returns new groups, so that the former ones can come back. The other
 * observers of a session follow its counted chronicle. */
export function put(a: Arrangement, ids: number[], box: string) {
  const next = copy(a);
  for (const id of ids) {
    if (next.second[id]) continue;
    const from = next.place[id];
    if (from !== box && next.counted[from] === id) delete next.counted[from];
    for (const k of [id, ...followers(next, id)]) next.place[k] = box;
  }
  return next;
}
export function takeOut(a: Arrangement, id: number) {
  const next = copy(a);
  if (next.counted[a.place[id]] === id) delete next.counted[a.place[id]];
  // The session still counts once.
  const [heir, ...others] = followers(a, id);
  if (heir) delete next.second[heir];
  for (const k of others) next.second[k] = heir;
  delete next.second[id];
  delete next.place[id];
  return next;
}
export function putInNewBox(
  a: Arrangement,
  words: ArrangeWords,
  ids: number[] = []
) {
  const { id } = nextBox(a, words);
  // Its number follows the groups shown, not the ids already used.
  const shown = a.boxes.map((b) => ({ ...b, id: '' }));
  const { name } = nextBox({ kind: a.kind, boxes: shown }, words);
  return put({ ...a, boxes: [...a.boxes, { id, name }] }, ids, id);
}
/** The chronicles stay in the project, without a group. */
export function dropBox(a: Arrangement, box: string) {
  const next = put(a, inBox(a, box), '');
  next.boxes = a.boxes.filter((b) => b.id !== box);
  return next;
}
/** Null: the name is already used. */
export function rename(a: Arrangement, box: string, name: string) {
  if (
    a.boxes.some(
      (b) => b.id !== box && projectName(b.name) === projectName(name)
    )
  )
    return null;
  return {
    ...a,
    boxes: a.boxes.map((b) => (b.id === box ? { ...b, name } : b)),
  };
}
export const count = (
  a: Arrangement,
  box: string,
  id: number
): Arrangement => ({
  ...a,
  counted: { ...a.counted, [box]: id },
});
/** One session coded by several observers: only the reference counts. */
export function join(a: Arrangement, reference: number, other: number) {
  const next = copy(a);
  for (const k of [other, ...followers(a, other)])
    if (k !== reference) {
      next.second[k] = reference;
      next.place[k] = next.place[reference];
    }
  delete next.second[reference];
  return next;
}
export function detach(a: Arrangement, id: number) {
  const next = keepApart(a, a.second[id], id);
  delete next.second[id];
  return next;
}
export const keepApart = (
  a: Arrangement,
  x: number,
  y: number
): Arrangement => ({
  ...copy(a),
  apart: [...a.apart, [x, y]],
});

/** The other observers that would become the counted one if this chronicle left. */
export const heirOf = (a: Arrangement, id: number) =>
  a.kind === 'duo' ? undefined : followers(a, id)[0];
/** Does this group still have the name ActoGraph gave it? */
function hasDefaultName(a: Arrangement, words: ArrangeWords) {
  const given = emptyArrangement(a.kind, words).boxes;
  const known = new Set(given.map((b) => projectName(b.name)));
  const first = projectName(nextBox({ kind: a.kind, boxes: [] }, words).name);
  const at = first.lastIndexOf('1');
  const numbered = (name: string) =>
    name.startsWith(first.slice(0, at)) &&
    name.endsWith(first.slice(at + 1)) &&
    /^\d+$/.test(name.slice(at, name.length - (first.length - at - 1)));
  return (name: string) =>
    known.has(projectName(name)) || numbered(projectName(name));
}
/** The groups asked for, added to the ones already there. Only the chronicles of the
 * proposal move. One without an answer stays where it is. */
export function withProposal(
  a: Arrangement,
  { boxes, place }: ArrangeProposal,
  words: ArrangeWords
) {
  const next = copy(a);
  const ids = new Map([['', '']]);
  for (const box of boxes) {
    const same = next.boxes.find(
      (b) => projectName(b.name) === projectName(box.name)
    );
    const id = same?.id ?? nextBox(next, words).id;
    if (!same) next.boxes.push({ ...box, id });
    ids.set(box.id, id);
  }
  let moved = next;
  for (const id of Object.keys(place).map(Number))
    moved = put(moved, [id], ids.get(place[id]) || a.place[id] || '');
  // The empty groups offered at the start have no use any more.
  const offered = hasDefaultName(a, words);
  moved.boxes = moved.boxes.filter(
    (b) => inBox(moved, b.id).length || !offered(b.name)
  );
  return moved;
}
/** Another comparison with the same chronicles. */
export function withMembers(a: Arrangement, from: Arrangement): Arrangement {
  const empty = a.kind === 'none' ? a.boxes[0].id : '';
  const next = {
    ...copy(a),
    place: {} as Arrangement['place'],
    apart: from.apart,
  };
  for (const id of Object.keys(from.place).map(Number))
    next.place[id] = a.place[id] ?? empty;
  for (const [id, reference] of Object.entries(next.second))
    if (next.place[+id] === undefined || next.place[reference] === undefined)
      delete next.second[+id];
  for (const [box, id] of Object.entries(next.counted))
    if (next.place[id] !== box) delete next.counted[box];
  return next;
}
/** After a change made elsewhere: keep these groups, with the chronicles added or
 * removed meanwhile. */
export function onto(
  after: Arrangement,
  before: Arrangement,
  latest: Arrangement
) {
  let next = copy(after);
  const boxes = new Set(after.boxes.map((b) => b.id));
  for (const id of Object.keys(latest.place).map(Number))
    if (before.place[id] === undefined && next.place[id] === undefined)
      next.place[id] = boxes.has(latest.place[id]) ? latest.place[id] : '';
  for (const id of Object.keys(before.place).map(Number))
    if (latest.place[id] === undefined && next.place[id] !== undefined)
      next = takeOut(next, id);
  return next;
}
/** A chronicle put back in the project finds again its place in the other comparisons. */
export function withFormerValues(
  edit: ProjectEdit,
  former: Map<number, Record<string, string>>,
  p: Pick<Project, 'criteria'>
): ProjectEdit {
  const criteria = edit.criteria ?? p.criteria;
  const known = (k: string, v: string) =>
    criteria.some((c) => c.id === k && c.values.some((x) => x.id === v));
  return {
    ...edit,
    assignments: edit.assignments?.map((x) => {
      if (!edit.add?.includes(x.observationId)) return x;
      const old = Object.entries(former.get(x.observationId) ?? {});
      const kept = old.filter(([k, v]) => k !== edit.groupBy && known(k, v));
      return { ...x, values: { ...Object.fromEntries(kept), ...x.values } };
    }),
  };
}

/** Deletes a comparison. The chronicles stay in the project. */
export const withoutComparison = (
  p: Pick<Project, 'criteria' | 'groupBy' | 'ungrouped'>,
  id: string
): ProjectEdit => ({
  criteria: p.criteria.filter((c) => c.id !== id),
  // No situation takes its place on its own: the graphs stay, without groups.
  ...(p.groupBy === id && !p.ungrouped && { ungrouped: 'none' as const }),
});
/** Puts a deleted comparison back, with the place of each chronicle still there. */
export function comparisonBack(
  p: Pick<Project, 'criteria' | 'groupBy' | 'members' | 'ungrouped'>,
  former: Pick<Project, 'criteria' | 'groupBy' | 'members' | 'ungrouped'>,
  id: string
): ProjectEdit {
  const at = former.criteria.findIndex((c) => c.id === id);
  if (at < 0 || p.criteria.some((c) => c.id === id)) return {};
  const criteria = [...p.criteria];
  criteria.splice(at, 0, former.criteria[at]);
  const values = new Map(
    former.members.map((m) => [m.observationId, m.values[id]])
  );
  return {
    criteria,
    // Shown again only if nothing else was chosen meanwhile.
    ...(former.groupBy === id && !p.groupBy
      ? {
          groupBy: id,
          ...(p.ungrouped !== former.ungrouped && {
            ungrouped: former.ungrouped ?? null,
          }),
        }
      : {}),
    assignments: p.members.flatMap((m) => {
      const value = values.get(m.observationId);
      return value
        ? [
            {
              observationId: m.observationId,
              values: { ...m.values, [id]: value },
            },
          ]
        : [];
    }),
  };
}

const pairKey = (x: number, y: number) => Math.min(x, y) + ' ' + Math.max(x, y);
/** Chronicles of the same period, both counted, that the user said nothing about. Two
 * observers already put in one session raise no question. */
export function openPairs(a: Arrangement, pairs: [number, number][]) {
  if (a.kind === 'duo') return [];
  const known = new Set(a.apart.map(([x, y]) => pairKey(x, y)));
  const counts = (id: number) => !!a.place[id] && !a.second[id];
  return pairs.filter(
    ([x, y]) => counts(x) && counts(y) && !known.has(pairKey(x, y))
  );
}
export function samePeriodPairs(items: ProjectCandidate[]) {
  const rows = items
    .filter((o) => o.startMs !== null)
    .sort((x, y) => Number(x.startMs) - Number(y.startMs) || x.id - y.id);
  const pairs: [number, number][] = [];
  rows.forEach((x, i) => {
    const end = Number(x.startMs) + x.elapsed;
    for (let j = i + 1; j < rows.length && Number(rows[j].startMs) < end; j++)
      if (samePeriod(x, rows[j])) pairs.push([x.id, rows[j].id]);
  });
  return pairs;
}
