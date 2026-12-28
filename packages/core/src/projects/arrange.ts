import { getCalendarDateParts } from '../utils/observation-time-zone';
import { Project, ProjectEdit, ProjectLabel, projectName } from './model';
import { nameParts } from './names';
import { ProjectChronicle, projectClock } from './periods';
import { separatedSessions, sessionReferences } from './sessions';

/** What the user says they compare: before and after a change, people, places,
 * moments, two observers of one session, or nothing in particular. */
export const PROJECT_KINDS = ['avant', 'gens', 'lieux', 'moment', 'duo', 'none'] as const;
/** `other`: groups from a project made before these choices existed. */
export type ProjectKind = (typeof PROJECT_KINDS)[number] | 'other';
/** A chronicle that could enter a project, without its readings. */
export type ProjectCandidate = Pick<
  ProjectChronicle,
  'id' | 'name' | 'items' | 'parcours' | 'startMs' | 'timeZone' | 'elapsed'
> & {
  /** No reading: nothing to compare yet. */
  empty?: boolean;
  /** Its protocol cannot be read. */
  unreadable?: boolean;
};
/** Default names, in the language of the user. */
export type ArrangeKey =
  | 'before'
  | 'after'
  | 'morning'
  | 'afternoon'
  | 'evening'
  | 'personN'
  | 'placeN'
  | 'momentN'
  | 'sessionN'
  | 'groupN'
  | 'gathered'
  | 'criterionAvant'
  | 'criterionGens'
  | 'criterionLieux'
  | 'criterionMoment';
export interface ArrangeWords {
  text: (key: ArrangeKey, params?: Record<string, string | number>) => string;
  locale: string;
}
/** Groups being prepared. Nothing in it is guessed: each place comes from the user. */
export interface Arrangement {
  kind: ProjectKind;
  boxes: ProjectLabel[];
  /** Group of each chronicle. '' : no group yet. Absent: not in the project. */
  place: Record<number, string>;
  /** Other observer -> counted chronicle of the same session. */
  second: Record<number, number>;
  /** Two observers: the counted chronicle chosen for each session. */
  counted: Record<string, number>;
  /** Pairs declared to be different situations at the same time. */
  apart: [number, number][];
}
/** Groups found because the user asked for them, to accept or refuse. */
export interface ArrangeProposal {
  boxes: ProjectLabel[];
  place: Arrangement['place'];
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const NEXT = {
  avant: 'groupN',
  gens: 'personN',
  lieux: 'placeN',
  moment: 'momentN',
  duo: 'sessionN',
  none: 'groupN',
  other: 'groupN',
} as const;

const timed = (
  o: ProjectCandidate,
): o is ProjectCandidate & { startMs: number; timeZone: string } =>
  o.startMs !== null && o.timeZone !== null;
const civil = (o: { startMs: number; timeZone: string }) =>
  getCalendarDateParts(new Date(o.startMs), o.timeZone || undefined);
/** Oldest first, then stopwatches, by name. */
const byStart = (locale: string) => (a: ProjectCandidate, b: ProjectCandidate) =>
  (timed(a) ? a.startMs : Infinity) - (timed(b) ? b.startMs : Infinity) ||
  a.name.localeCompare(b.name, locale, { numeric: true });

/** Each part of the names, for the user to say which one gives the group. */
export function projectNameColumns(items: ProjectCandidate[]) {
  const rows = items.map((o) => nameParts(o.name));
  const size = Math.max(0, ...rows.map((r) => r.length));
  return Array.from({ length: size }, (_, index) => {
    const values = new Map<string, string>();
    for (const parts of rows)
      if (parts[index])
        values.set(
          projectName(parts[index]),
          values.get(projectName(parts[index])) ?? parts[index],
        );
    return {
      index,
      values: [...values.values()],
      missing: rows.filter((r) => !r[index]).length,
    };
  });
}
function proposal(
  items: ProjectCandidate[],
  locale: string,
  groupOf: (o: ProjectCandidate) => string | null,
): ArrangeProposal {
  const boxes = new Map<string, ProjectLabel>();
  const place: Arrangement['place'] = {};
  // The groups keep the order in which they were observed.
  for (const o of [...items].sort(byStart(locale))) {
    const name = groupOf(o);
    if (!name) {
      place[o.id] = '';
      continue;
    }
    const key = projectName(name);
    const box = boxes.get(key) ?? { id: 'b' + (boxes.size + 1), name: upper(name) };
    boxes.set(key, box);
    place[o.id] = box.id;
  }
  return { boxes: [...boxes.values()], place };
}
/** Groups from one part of the names, the one the user pointed at. */
export const arrangeByName = (items: ProjectCandidate[], index: number, { locale }: ArrangeWords) =>
  proposal(items, locale, (o) => nameParts(o.name)[index] ?? null);

function ordered(
  items: ProjectCandidate[],
  rankOf: (o: ProjectCandidate) => number | null,
  nameOf: (rank: number) => string,
): ArrangeProposal {
  const place: Arrangement['place'] = {};
  const ranks = new Set<number>();
  for (const o of items) {
    const rank = rankOf(o);
    if (rank !== null) ranks.add(rank);
    place[o.id] = rank === null ? '' : 'b' + (rank + 1);
  }
  const boxes = [...ranks]
    .sort((a, b) => a - b)
    .map((rank) => ({ id: 'b' + (rank + 1), name: nameOf(rank) }));
  return { boxes, place };
}
/** Morning before 12:00, afternoon until 18:00, evening and night after. */
export function arrangeByHour(items: ProjectCandidate[], { text }: ArrangeWords) {
  const rank = (o: ProjectCandidate) => {
    const ms = projectClock(o as ProjectChronicle, 0);
    return ms === null ? null : ms < 12 * 3600000 ? 0 : ms < 18 * 3600000 ? 1 : 2;
  };
  return ordered(items, rank, (n) => text((['morning', 'afternoon', 'evening'] as const)[n]));
}
/** From Monday to Sunday, in the time zone of each chronicle. */
export function arrangeByWeekday(items: ProjectCandidate[], { locale }: ArrangeWords) {
  const rank = (o: ProjectCandidate) => {
    if (!timed(o)) return null;
    const { year, month, day } = civil(o);
    return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
  };
  return ordered(items, rank, (n) =>
    // 1 January 2024 is a Monday.
    upper(
      new Date(Date.UTC(2024, 0, 1 + n)).toLocaleDateString(locale, {
        weekday: 'long',
        timeZone: 'UTC',
      }),
    ),
  );
}
/** Before, or from, the day of the change given by the user (YYYY-MM-DD). */
export function arrangeByDate(items: ProjectCandidate[], date: string, { text }: ArrangeWords) {
  const place: Arrangement['place'] = {};
  for (const o of items) {
    if (!date || !timed(o)) {
      place[o.id] = '';
      continue;
    }
    const { year, month, day } = civil(o);
    const pad = (n: number, size: number) => String(n).padStart(size, '0');
    place[o.id] = [pad(year, 4), pad(month, 2), pad(day, 2)].join('-') < date ? 'b1' : 'b2';
  }
  return {
    boxes: [
      { id: 'b1', name: text('before') },
      { id: 'b2', name: text('after') },
    ],
    place,
  };
}
/** Almost one group per chronicle: there is nothing useful to propose. */
export function scatteredProposal({ boxes, place }: ArrangeProposal) {
  const placed = Object.values(place).filter(Boolean).length;
  return placed > 3 && boxes.length * 3 > placed * 2;
}

/** Observed at the same time: at least half of the shorter one, with a real clock and
 * a category in common. This raises a question, nothing else. */
export function samePeriod(a: ProjectCandidate, b: ProjectCandidate) {
  if (a.id === b.id || !timed(a) || !timed(b)) return false;
  const both =
    Math.min(a.startMs + a.elapsed, b.startMs + b.elapsed) - Math.max(a.startMs, b.startMs);
  const names = new Set(a.items.map((c) => projectName(c.name)));
  return (
    both > 0 &&
    both * 2 >= Math.min(a.elapsed, b.elapsed) &&
    b.items.some((c) => names.has(projectName(c.name)))
  );
}

/** A group added by the user. Its name is never one already used. */
export function nextBox(
  { boxes, kind }: Pick<Arrangement, 'boxes' | 'kind'>,
  { text }: ArrangeWords,
) {
  const names = new Set(boxes.map((b) => projectName(b.name)));
  const ids = new Set(boxes.map((b) => b.id));
  for (let n = boxes.length + 1; ; n++) {
    const name = text(NEXT[kind], { n });
    if (!names.has(projectName(name)) && !ids.has('b' + n)) return { id: 'b' + n, name };
  }
}
/** Empty groups to fill. Their names can be changed. */
export function emptyArrangement(kind: ProjectKind, words: ArrangeWords): Arrangement {
  const a: Arrangement = { kind, boxes: [], place: {}, second: {}, counted: {}, apart: [] };
  if (kind === 'avant')
    a.boxes = [
      { id: 'b1', name: words.text('before') },
      { id: 'b2', name: words.text('after') },
    ];
  else if (kind === 'none') a.boxes = [{ id: 'b1', name: words.text('gathered') }];
  else for (let i = 0; i < (kind === 'duo' ? 1 : 2); i++) a.boxes.push(nextBox(a, words));
  return a;
}

const GROUPED = ['avant', 'gens', 'lieux', 'moment'] as const;
const isGrouped = (kind: ProjectKind) => kind !== 'duo' && kind !== 'none';
/** What a saved project compares. */
export function projectKind(p: Pick<Project, 'groupBy' | 'members' | 'ungrouped'>): ProjectKind {
  if (p.groupBy) return GROUPED.find((k) => k === p.groupBy) ?? 'other';
  if (p.ungrouped) return p.ungrouped;
  // Projects made before this choice. Two observers for at least a third of the sessions: they are what is compared, even
  // after a chronicle noted alone was added.
  const counted = p.members.filter((m) => !m.secondOf).map((m) => m.observationId);
  const references = new Set(p.members.map((m) => m.secondOf));
  const twice = counted.filter((id) => references.has(id)).length;
  return twice && twice * 3 >= counted.length ? 'duo' : 'none';
}

/** Counted chronicle of each other one of its session. When it leaves the groups,
 * another one of the session counts, as in a saved project. */
function referencesOf(a: Arrangement) {
  const codings = Object.entries(a.place).map(([key, box]) => {
    const observationId = Number(key);
    let secondOf: number | undefined = a.second[observationId];
    if (a.kind === 'duo') {
      const counted: number | undefined = a.counted[box];
      const chosen = counted !== undefined && counted !== observationId && a.place[counted] === box;
      secondOf = chosen ? counted : undefined;
    }
    return { observationId, secondOf: secondOf ?? null };
  });
  return sessionReferences(codings, (id) => a.place[id] !== undefined);
}

/** The groups of a saved project for one comparison. `criterionId` is the comparison
 * the user made earlier. Without it, the groups start empty: the chronicles of the
 * project wait for their group. */
export function arrangementOf(
  p: Project,
  kind: ProjectKind,
  words: ArrangeWords,
  criterionId = kind === projectKind(p) ? p.groupBy : kind,
): Arrangement {
  const second = Object.fromEntries(
    p.members.flatMap((m) => (m.secondOf ? [[m.observationId, m.secondOf]] : [])),
  ) as Arrangement['second'];
  const criterion = p.criteria.find((c) => c.id === criterionId);
  const inside = new Set(p.members.map((m) => m.observationId));
  const root = (id: number) => second[id] ?? id;
  const apart = (p.separate ?? []).flatMap((set) => {
    const ids = set.filter((id) => inside.has(id));
    return ids.flatMap((x, i) =>
      ids
        .slice(i + 1)
        .filter((y) => root(x) !== root(y))
        .map((y): [number, number] => [x, y]),
    );
  });
  const a: Arrangement = { ...emptyArrangement(kind, words), second, apart };
  if (kind === 'duo') {
    a.second = {};
    const boxes: ProjectLabel[] = [];
    for (const m of p.members) {
      if (m.secondOf) continue;
      const others = p.members.filter((x) => x.secondOf === m.observationId);
      if (!others.length) {
        a.place[m.observationId] = '';
        continue;
      }
      const box = nextBox({ boxes, kind }, words);
      boxes.push(box);
      a.counted[box.id] = m.observationId;
      for (const x of [m, ...others]) a.place[x.observationId] = box.id;
    }
    if (boxes.length) a.boxes = boxes;
    return a;
  }
  if (criterion && isGrouped(kind)) a.boxes = criterion.values.map((v) => ({ ...v }));
  for (const m of p.members)
    a.place[m.observationId] =
      kind === 'none' ? a.boxes[0].id : (criterion && m.values[criterion.id]) || '';
  for (const [id, reference] of Object.entries(second)) a.place[+id] = a.place[reference] ?? '';
  return a;
}

/** Everything the groups change in the project, in one edit. The other comparisons
 * already prepared are kept. */
export function arrangementEdit(
  a: Arrangement,
  words: ArrangeWords,
  p?: Project,
  criterionId = p && a.kind === projectKind(p) ? p.groupBy : null,
): ProjectEdit {
  const ids = Object.keys(a.place).map(Number);
  const members = new Map(p?.members.map((m) => [m.observationId, m]));
  const group = isGrouped(a.kind) ? criterionId ?? a.kind : null;
  const references = referencesOf(a);
  const edit: ProjectEdit = {
    groupBy: group,
    ...((a.kind === 'duo' || a.kind === 'none') && { ungrouped: a.kind }),
    assignments: ids.map((observationId) => {
      const secondOf = references.get(observationId) ?? null;
      const values = { ...members.get(observationId)?.values };
      if (group) {
        const place = a.place[secondOf ?? observationId];
        if (place) values[group] = place;
        else delete values[group];
      }
      return { observationId, values, secondOf };
    }),
  };
  const add = ids.filter((id) => !members.has(id));
  const remove = [...members.keys()].filter((id) => a.place[id] === undefined);
  if (add.length) edit.add = add;
  if (remove.length) edit.remove = remove;
  // Only the new answers: the project keeps the earlier ones.
  const known = p ? separatedSessions(p) : () => false;
  const root = (id: number) => references.get(id) ?? id;
  const separate = a.apart.filter(
    ([x, y]) =>
      a.place[x] !== undefined && a.place[y] !== undefined && root(x) !== root(y) && !known(x, y),
  );
  if (separate.length) edit.separate = separate;
  if (group) {
    const old = p?.criteria ?? [];
    const saved = old.find((c) => c.id === group);
    let name = saved?.name ?? '';
    if (!saved) {
      const titles = {
        avant: 'criterionAvant',
        gens: 'criterionGens',
        lieux: 'criterionLieux',
        moment: 'criterionMoment',
      } as const;
      const title = words.text(titles[a.kind as keyof typeof titles] ?? 'groupN', { n: 1 });
      const taken = new Set(old.map((c) => projectName(c.name)));
      name = title;
      for (let n = 2; taken.has(projectName(name)); n++) name = title + ' ' + n;
    }
    const next = {
      id: group,
      name,
      values: a.boxes.map((b) => ({ id: b.id, name: b.name.trim() })),
    };
    edit.criteria = saved ? old.map((c) => (c.id === group ? next : c)) : [...old, next];
  }
  return edit;
}

/** What is missing before the comparison can be shown. */
export function arrangementProblem(a: Arrangement) {
  const inside = (id: string) => Object.keys(a.place).filter((k) => a.place[+k] === id);
  if (a.kind === 'none') return Object.keys(a.place).length ? null : ('missingOne' as const);
  if (a.kind === 'duo') {
    const used = a.boxes.filter((b) => inside(b.id).length);
    if (!used.length || used.some((b) => inside(b.id).length < 2)) return 'missingDuo' as const;
    return used.every((b) => inside(b.id).includes(String(a.counted[b.id])))
      ? null
      : ('missingCounted' as const);
  }
  const references = referencesOf(a);
  const filled = a.boxes.filter((b) => inside(b.id).some((k) => !references.has(+k)));
  return filled.length > 1 ? null : ('missing' as const);
}
