import {
  ProjectData,
  ProjectEdit,
  ProjectLink,
  ProjectSource,
  ProjectLabel,
  ProjectError,
  ProjectMember,
  check,
  required,
  projectName,
  separateSets,
  PROJECT_GRAPH_SCALE_MIN,
} from './model';
import { projectColor, reconcileProject } from './protocol';
import { joinSession, resolveSessions, separateSessions } from './sessions';
import { MAX_GRAPH_FRIEZE_HEIGHT, MIN_GRAPH_FRIEZE_HEIGHT } from '../utils/observation-graph-meta';

export function fields(value: unknown, keys: string) {
  check(value && typeof value === 'object' && !Array.isArray(value));
  const allowed = keys.split(' ');
  check(Object.keys(value).every((k) => allowed.includes(k)));
}
export function label(value: unknown, max = 256) {
  check(typeof value === 'string' && value.trim() && value.length <= max && !value.includes('\0'));
}
export function validId(id: number) {
  return Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
}
function labels(items: ProjectLabel[], limit: number) {
  check(Array.isArray(items) && items.length <= limit);
  const names = new Set<string>();
  const ids = new Set<string>();
  for (const item of items) {
    check(item && typeof item === 'object');
    label(item.name);
    check(
      typeof item.id === 'string' &&
        /^[a-zA-Z0-9_-]{1,80}$/.test(item.id) &&
        !(item.id in Object.prototype),
    );
    const name = projectName(item.name);
    check(!names.has(name) && !ids.has(item.id));
    names.add(name);
    ids.add(item.id);
  }
  return ids;
}
function criteriaMap(p: ProjectData) {
  labels(p.criteria, 100);
  const criteria = new Map<string, Set<string>>();
  for (const c of p.criteria) {
    fields(c, 'id name values');
    criteria.set(c.id, labels(c.values, 500));
    for (const v of c.values) fields(v, 'id name');
  }
  return criteria;
}
function record(value: unknown) {
  check(value && typeof value === 'object' && !Array.isArray(value));
}
export function validateData(p: ProjectData, maxMembers = 300) {
  fields(
    p,
    'name description criteria groupBy members links separate ungrouped settings display nextKey',
  );
  label(p.name);
  check(
    typeof p.description === 'string' &&
      p.description.length <= 10000 &&
      !p.description.includes('\0'),
  );
  check(validId(p.nextKey));
  const criteria = criteriaMap(p);
  check(p.groupBy === null || criteria.has(p.groupBy));
  check(p.ungrouped === undefined || p.ungrouped === 'duo' || p.ungrouped === 'none');
  check(Array.isArray(p.members) && p.members.length <= maxMembers);
  const byId = new Map(p.members.map((m) => [m.observationId, m]));
  check(byId.size === p.members.length);
  for (const m of p.members) {
    fields(m, 'observationId values secondOf bindings dormant');
    check(validId(m.observationId) && Array.isArray(m.bindings));
    if (m.dormant !== undefined)
      check(
        Array.isArray(m.dormant) &&
          m.dormant.length <= 10000 &&
          m.dormant.every(
            (d) =>
              Array.isArray(d) &&
              d.length === 2 &&
              typeof d[0] === 'string' &&
              d[0].length <= 100 &&
              typeof d[1] === 'string' &&
              /^[oc][cd][1-9]\d{0,9}$/.test(d[1]),
          ),
      );
    check(
      m.secondOf === null ||
        (m.secondOf !== m.observationId && byId.get(m.secondOf)?.secondOf === null),
    );
    record(m.values);
    for (const [k, v] of Object.entries(m.values)) check(criteria.get(k)?.has(v));
  }
  record(p.links);
  // Chronicles in the trash stay in these sets, so do not require members.
  if (p.separate !== undefined)
    check(
      Array.isArray(p.separate) &&
        p.separate.length <= 1000 &&
        p.separate.every(
          (ids) =>
            Array.isArray(ids) &&
            ids.length > 1 &&
            ids.length <= 10000 &&
            ids.every(validId) &&
            new Set(ids).size === ids.length,
        ),
    );
  fields(p.settings, 'includePauses includeSessionGaps');
  check(
    typeof p.settings.includePauses === 'boolean' &&
      typeof p.settings.includeSessionGaps === 'boolean',
  );
  const d = p.display;
  fields(d, 'base height friezeHeight colors categories scale');
  check(
    (d.base === 'start' || d.base === 'clock') &&
      Number.isInteger(d.height) &&
      d.height >= 12 &&
      d.height <= 60,
  );
  if (d.friezeHeight !== undefined)
    check(
      Number.isInteger(d.friezeHeight) &&
        d.friezeHeight >= MIN_GRAPH_FRIEZE_HEIGHT &&
        d.friezeHeight <= MAX_GRAPH_FRIEZE_HEIGHT,
    );
  if (d.scale !== undefined)
    check(Number.isInteger(d.scale) && d.scale >= PROJECT_GRAPH_SCALE_MIN && d.scale <= 100);
  record(d.colors);
  record(d.categories);
  for (const color of Object.values(d.colors))
    check(typeof color === 'string' && projectColor.test(color));
  for (const view of Object.values(d.categories)) {
    fields(view, 'visible mode imposed');
    check(view.imposed === undefined || view.imposed === true);
    check(typeof view.visible === 'boolean' && (view.mode === 'normal' || view.mode === 'frieze'));
  }
}

export function projectEditIds(edit: ProjectEdit) {
  fields(
    edit,
    'name description add remove criteria groupBy assignments session separate separated ungrouped order settings display link split',
  );
  if (edit.session !== undefined) {
    fields(edit.session, 'reference others');
    const { reference, others } = edit.session;
    check(validId(reference) && Array.isArray(others) && others.length);
    check(!others.includes(reference));
  }
  const sets = separateSets(edit);
  for (const set of sets) check(Array.isArray(set) && set.length > 1);
  for (const list of [
    edit.add,
    edit.remove,
    edit.split?.observationIds,
    edit.session?.others,
    edit.order,
    ...sets,
  ]) {
    if (list !== undefined)
      check(
        Array.isArray(list) &&
          list.length <= 300 &&
          list.every(validId) &&
          new Set(list).size === list.length,
      );
  }
  return edit.add ?? [];
}

/** Sets still useful once the removed chronicles are forgotten. */
function separate(sets: ProjectData['separate'], removed: Set<number>) {
  const left = (sets ?? [])
    .map((ids) => ids.filter((id) => !removed.has(id)))
    .filter((ids) => ids.length > 1);
  return left.length ? { separate: left } : {};
}

/** The members in the order of the user, who lists each of them once. */
function ordered(members: ProjectMember[], order: number[]) {
  const byId = new Map(members.map((m) => [m.observationId, m]));
  check(order.length === members.length);
  return order.map((id) => required(byId.get(id)));
}

/** A name kept for several lines may leave with the only chronicle that uses it. The
 * others stay together: the next one gives its name, with the choices made for them. */
function keepMatches(p: ProjectData) {
  const used = new Set(p.members.flatMap((m) => [...m.bindings, ...(m.dormant ?? [])]).map((b) => b[1]));
  const heirs = new Map<string, string>();
  const links: ProjectData['links'] = {};
  for (const m of p.members)
    for (const [, key] of m.bindings) {
      const to = p.links[key];
      if (to && to !== 'apart' && !used.has(to) && !heirs.has(to)) heirs.set(to, key);
    }
  if (!heirs.size) return;
  for (const [key, to] of Object.entries(p.links)) {
    const next = heirs.get(to) ?? to;
    if (next !== key) links[key] = next;
  }
  const moved = <T>(values: Record<string, T>) =>
    Object.fromEntries(Object.entries(values).map(([key, v]) => [heirs.get(key) ?? key, v]));
  const { colors, categories } = p.display;
  p.links = links;
  p.display = { ...p.display, colors: moved(colors), categories: moved(categories) };
}

/** Return a new snapshot. Never accept bindings, nextKey or links from a PATCH. */
export function editProject(
  input: ProjectData,
  sources: ProjectSource[],
  edit: ProjectEdit,
): ProjectData {
  if (Array.isArray(edit.link)) {
    // One after the other: each one is checked on the result of those before it.
    const [first, ...others] = edit.link;
    check(first && others.length < 200);
    return others.reduce(
      (p, link) => editProject(p, sources, { link }),
      editProject(input, sources, { ...edit, link: first }),
    );
  }
  const add = projectEditIds(edit);
  const ids = new Set(input.members.map((m) => m.observationId));
  const removed = new Set(edit.remove);
  for (const id of removed) check(ids.has(id));
  const sourceMap = new Map(sources.map((o) => [o.id, o]));
  for (const id of add) {
    check(!ids.has(id) && sourceMap.has(id));
    if (sourceMap.get(id)?.parcours) throw new ProjectError('PROJECT_PARCOURS');
  }
  let members = resolveSessions(input.members, (id) => ids.has(id) && !removed.has(id));
  for (const observationId of add)
    members.push({ observationId, values: {}, secondOf: null, bindings: [] });
  if (edit.order) members = ordered(members, edit.order);
  const { name, description, groupBy, settings, display, links, nextKey } = input;
  const p: ProjectData = {
    name,
    description,
    groupBy,
    settings,
    display,
    links,
    ...separate(input.separate, removed),
    ...(input.ungrouped && { ungrouped: input.ungrouped }),
    nextKey,
    criteria: input.criteria,
    members,
  };
  for (const key of [
    'name',
    'description',
    'criteria',
    'settings',
    'display',
    'groupBy',
    'ungrouped',
  ] as const) {
    if (key in edit) Object.assign(p, { [key]: edit[key] });
  }
  if (edit.ungrouped === null) delete p.ungrouped;
  // The full height is the absence of a choice, which earlier versions can read.
  if (edit.display?.scale === 100) {
    p.display = { ...edit.display };
    delete p.display.scale;
  }
  const criteria = criteriaMap(p);
  if (edit.groupBy === undefined && p.groupBy && !criteria.has(p.groupBy)) p.groupBy = null;
  for (const m of members)
    m.values = Object.fromEntries(
      Object.entries(m.values).filter(([k, v]) => criteria.get(k)?.has(v)),
    );
  if (edit.assignments !== undefined) {
    check(Array.isArray(edit.assignments) && edit.assignments.length <= 300);
    const seen = new Set<number>();
    for (const change of edit.assignments) {
      fields(change, 'observationId values secondOf');
      const m = members.find((x) => x.observationId === change.observationId);
      check(m && !seen.has(m.observationId));
      seen.add(m.observationId);
      if (change.values !== undefined) m.values = change.values;
      if (change.secondOf !== undefined) m.secondOf = change.secondOf;
    }
  }
  if (edit.separated !== undefined) {
    check(Array.isArray(edit.separated));
    if (edit.separated.length) Object.assign(p, { separate: edit.separated });
    else delete p.separate;
  }
  if (edit.session) {
    const separate = joinSession(members, p.separate, edit.session);
    if (separate) Object.assign(p, { separate });
  }
  for (const set of separateSets(edit))
    Object.assign(p, { separate: separateSessions(members, p.separate, set) });
  // A trash restore on desktop can take a full project above the creation
  // limit. It must remain readable and allow members to be removed.
  validateData(p, add.length ? 300 : Math.max(300, input.members.length));
  if (removed.size && !edit.display) keepMatches(p);
  const { data, nodes } = reconcileProject(p, sources);
  if (edit.display) {
    check(
      Object.keys(data.display.colors).length === Object.keys(p.display.colors).length &&
        Object.keys(data.display.categories).length === Object.keys(p.display.categories).length,
    );
  }
  check(!(edit.split && edit.link));
  if (edit.split !== undefined) {
    fields(edit.split, 'key observationIds');
    check(Array.isArray(edit.split.observationIds));
    const { key, observationIds } = edit.split;
    const set = new Set(observationIds);
    const node = nodes.find((n) => n.key === key);
    check(node && set.size && set.size < new Set(node.sources.map((s) => s.observationId)).size);
    const fresh = key.slice(0, 2) + data.nextKey++;
    for (const id of set) {
      const m = data.members.find((m) => m.observationId === id);
      check(m && m.bindings.some((b) => b[1] === key));
      m.bindings = m.bindings.map(([item, k]) => [item, k === key ? fresh : k]);
    }
    data.links[fresh] = 'apart';
  }
  if (edit.link !== undefined) {
    fields(edit.link, 'from to');
    const { from, to } = edit.link;
    const a = nodes.find((n) => n.key === from);
    check(a);
    if (to === null) delete data.links[from];
    else if (to === 'apart') data.links[from] = to;
    else {
      const b = nodes.find((n) => n.key === to);
      check(
        b &&
          from !== to &&
          a.category === b.category &&
          a.kind === b.kind &&
          (!b.link || b.link === 'apart'),
      );
      const redirects = new Map([[from, to]]);
      if (!a.category) {
        // One source cannot contribute overlapping timelines.
        const owners = new Set(
          nodes
            .filter((n) => n.key === to || n.link === to)
            .flatMap((n) => n.sources.map((s) => s.observationId)),
        );
        check(
          !nodes.some(
            (n) =>
              (n.key === from || n.link === from) &&
              n.sources.some((s) => owners.has(s.observationId)),
          ),
        );
        const peers = new Map(
          nodes
            .filter((n) => n.category === to)
            .map((n) => [projectName(n.name), n.link && n.link !== 'apart' ? n.link : n.key]),
        );
        for (const n of nodes)
          if (n.category === from && !n.link) {
            const peer = peers.get(projectName(n.name));
            if (peer) redirects.set(n.key, peer);
          }
      }
      // Move incoming matches together, including those of homonymous codes
      // matched automatically when joining two categories.
      for (const [k, old] of Object.entries(data.links)) {
        const next = redirects.get(old);
        if (next) data.links[k] = next;
      }
      for (const [key, destination] of redirects) {
        // Selecting this destination supersedes any suspended outgoing match.
        if (data.links[destination] !== 'apart') delete data.links[destination];
        data.links[key] = destination;
      }
    }
  }
  return reconcileProject(data, sources).data;
}

/** The links that give back the decisions of `before`, on the project `after` that an
 * answer produced from it. */
export function undoProjectLinks(
  before: ProjectData,
  after: ProjectData,
  sources: ProjectSource[],
): ProjectLink[] {
  const links: ProjectLink[] = [];
  let now = after;
  const apply = (link: ProjectLink) => {
    now = editProject(now, sources, { link });
    links.push(link);
  };
  // Categories first: joining or parting them also moves their observables.
  for (const prefix of ['c', 'o']) {
    const changed = Object.keys({ ...now.links, ...before.links }).filter(
      (key) => key.startsWith(prefix) && now.links[key] !== before.links[key],
    );
    for (const from of changed) if (now.links[from]) apply({ from, to: null });
    for (const from of changed) if (before.links[from]) apply({ from, to: before.links[from] });
  }
  return links;
}
