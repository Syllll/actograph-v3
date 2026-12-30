import { ProtocolItemActionEnum } from '../enums';
import { splitCategoryObservables } from '../statistics';
import { normalizeGraphColor } from '../utils/graph-color';
import { mergeGraphPreferences } from '../utils/graph-preferences';
import { farthestColor, isDistinctColor, PROJECT_POINT_COLOR } from './colors';
import { ProjectData, ProjectSource, ProjectMember, projectName, check, required } from './model';
import { IProtocolItem } from '../types';
import { ProjectMatch, projectMatches } from './matches';

export interface ProjectNode {
  key: string;
  name: string;
  category: string | null;
  kind: 'continuous' | 'discrete';
  sources: { observationId: number; itemId: string; name: string }[];
  color?: string;
  link?: string;
}
export interface ProjectCategory extends ProjectNode {
  ids: number[];
  codes: (ProjectNode & { ids: number[] })[];
}
export interface ProjectProtocol {
  data: ProjectData;
  nodes: ProjectNode[];
  categories: ProjectCategory[];
  extras: ProjectNode[];
  pending: ProjectNode[];
  /** Categories, then observables, that may be one and the same. Only a question. */
  matches: ProjectMatch[];
}

interface Entry {
  member: ProjectMember;
  item: IProtocolItem;
  /** Its category: an observable without a colour takes the one of the category. */
  parent?: IProtocolItem;
  category: string | null;
  kind: ProjectNode['kind'];
  old?: string;
}
export const projectColor = /^#[\da-f]{6}$/i;
function sourceColor({ item, parent }: Entry) {
  const value = mergeGraphPreferences(parent?.graphPreferences, item.graphPreferences)?.color;
  const normalized = typeof value === 'string' ? normalizeGraphColor(value, '') : '';
  return projectColor.test(normalized) ? normalized : undefined;
}
const target = (node: ProjectNode) => (node.link && node.link !== 'apart' ? node.link : node.key);

/** Rebuild both levels. Reserve surviving keys before matching new names,
 * including when the first member was removed or a protocol was reordered. */
export function reconcileProject(input: ProjectData, sources: ProjectSource[]): ProjectProtocol {
  const sourcesById = new Map(sources.map((o) => [o.id, o]));
  const members: ProjectMember[] = input.members.map((m) => ({ ...m, bindings: [] }));
  // Decisions about items that are absent for now (a Parcours, a removed
  // observable) wait here with their identifiers until the item comes back.
  const earlier = input.members.map((m) => new Map([...(m.dormant ?? []), ...m.bindings]));
  const data = { ...input, members, links: {} as Record<string, string> };
  const nodes = new Map<string, ProjectNode>();
  const entries: Entry[] = [];
  const bindings = new Map<number, Map<string, string>>();
  members.forEach((member, i) => {
    const source = sourcesById.get(member.observationId);
    check(source);
    if (source.parcours) return;
    const old = earlier[i];
    bindings.set(source.id, old);
    for (const item of source.items) {
      const kind = item.action === ProtocolItemActionEnum.Discrete ? 'discrete' : 'continuous';
      entries.push({ member, item, kind, category: null, old: old.get(item.id) });
    }
  });
  const register = (list: Entry[]) => {
    const names = new Map<string, string>();
    const originals = new Map<string, string>();
    const occupied = new Map<number, Set<string>>();
    const result = new Map<Entry, ProjectNode>();
    for (const existing of [true, false]) {
      for (const entry of list) {
        const { item, category, kind, old } = entry;
        const prefix = (category ? 'o' : 'c') + (kind === 'continuous' ? 'c' : 'd');
        const stable = old?.startsWith(prefix);
        if (!!stable !== existing) continue;
        const name = prefix + '|' + category + '|' + projectName(item.name);
        // A category split can divide an existing observable cluster.
        const origin = old + '|' + category;
        const known =
          stable && old
            ? originals.get(origin) ?? (!nodes.has(old) ? old : undefined)
            : names.get(name);
        let key = known ?? prefix + data.nextKey++;
        const used = occupied.get(entry.member.observationId) ?? new Set<string>();
        if (!category) {
          // A new or restored chronicle may contain BOTH categories of
          // an earlier match. Never superpose its two independent timelines.
          const link = input.links[key];
          const effective = link && link !== 'apart' ? link : key;
          if (used.has(effective)) {
            key = prefix + data.nextKey++;
            used.add(key);
          } else used.add(effective);
        } else if (used.has(key)) {
          // Two observables of one chronicle never share their own key.
          key = prefix + data.nextKey++;
          used.add(key);
        } else used.add(key);
        occupied.set(entry.member.observationId, used);
        if (stable && !originals.has(origin)) originals.set(origin, key);
        if (!names.has(name)) names.set(name, key);
        let node = nodes.get(key);
        if (!node) {
          node = { key, name: item.name, category, kind, sources: [] };
          nodes.set(key, node);
        }
        result.set(entry, node);
      }
    }
    for (const e of list) {
      const node = required(result.get(e));
      const { id: itemId, name } = e.item;
      e.member.bindings.push([itemId, node.key]);
      node.sources.push({ observationId: e.member.observationId, itemId, name });
      node.color ??= sourceColor(e);
      const to = input.links[node.key];
      const other = nodes.get(to);
      if (
        to === 'apart' ||
        (other &&
          other.key !== node.key &&
          other.kind === node.kind &&
          other.category === node.category &&
          (!input.links[to] || input.links[to] === 'apart'))
      ) {
        data.links[node.key] = node.link = to;
      }
    }
    return result;
  };
  const parents = register(entries);
  const children: Entry[] = [];
  for (const e of entries) {
    const node = required(parents.get(e));
    for (const item of splitCategoryObservables(e.item).stateObservables) {
      children.push({
        item,
        parent: e.item,
        member: e.member,
        kind: e.kind,
        category: target(node),
        old: bindings.get(e.member.observationId)?.get(item.id),
      });
    }
  }
  const childNodes = register(children);
  const all = [...nodes.values()];
  const primary = new Set(members.filter((m) => m.secondOf == null).map((m) => m.observationId));
  const owners = new Map<string, Set<number>>();
  for (const n of all) {
    const key = target(n);
    const ids = owners.get(key) ?? new Set<number>();
    for (const s of n.sources) if (primary.has(s.observationId)) ids.add(s.observationId);
    owners.set(key, ids);
  }
  const preferred = new Map<string, string>();
  for (const e of children) {
    const value = sourceColor(e);
    if (!value) continue;
    const key = target(required(childNodes.get(e)));
    if (!preferred.has(key)) preferred.set(key, value);
  }
  const categories: ProjectCategory[] = all
    .filter((n) => !n.category && target(n) === n.key)
    .map((n) => ({ ...n, ids: [...required(owners.get(n.key))], codes: [] }));
  const byKey = new Map(categories.map((c) => [c.key, c]));
  const extras: ProjectNode[] = [];
  for (const n of all) {
    if (!n.category) continue;
    const cat = required(byKey.get(n.category));
    const ids = [...(owners.get(n.key) ?? [])];
    if (target(n) === n.key) cat.codes.push({ ...n, ids });
    if ((ids.length && ids.length < cat.ids.length) || target(n) !== n.key) extras.push(n);
  }
  let rank = 0;
  for (const cat of categories) {
    const taken: string[] = [];
    const uncolored = [];
    const discrete = cat.kind === 'discrete';
    for (const code of cat.codes) {
      code.color = data.display.colors[code.key];
      if (code.color) taken.push(code.color);
    }
    for (const code of cat.codes) {
      if (code.color) continue;
      const color = preferred.get(code.key);
      if (!color || (!discrete && !isDistinctColor(color, taken))) uncolored.push(code);
      else {
        code.color = color;
        taken.push(color);
      }
    }
    if (discrete) {
      for (const code of uncolored) code.color = PROJECT_POINT_COLOR;
      continue;
    }
    for (const code of uncolored) {
      code.color = farthestColor(rank, taken);
      taken.push(code.color);
    }
    if (cat.codes.length) rank++;
  }
  const dormantKeys = new Set<string>();
  data.members.forEach((m, i) => {
    const present = new Set(m.bindings.map(([id]) => id));
    const dormant = [...earlier[i]].filter(([id]) => !present.has(id));
    if (dormant.length) m.dormant = dormant;
    else delete m.dormant;
    for (const [, key] of dormant) dormantKeys.add(key);
  });
  // Either end of a match may disappear temporarily. Keep that decision in
  // storage only. A shared key is still active if any member supplies it.
  const absent = (key: string) => !nodes.has(key) && dormantKeys.has(key);
  for (const [key, to] of Object.entries(input.links)) {
    if (absent(key) && (to === 'apart' || nodes.has(to) || absent(to))) data.links[key] = to;
    else if (nodes.has(key) && absent(to)) data.links[key] = to;
  }
  const { colors, categories: views } = data.display;
  data.display = {
    ...data.display,
    colors: Object.fromEntries(
      Object.entries(colors).filter(
        ([key]) => nodes.get(key)?.category || (dormantKeys.has(key) && key.startsWith('o')),
      ),
    ),
    categories: Object.fromEntries(
      Object.entries(views).filter(
        ([key]) =>
          (nodes.has(key) && !nodes.get(key)?.category) ||
          (dormantKeys.has(key) && key.startsWith('c')),
      ),
    ),
  };
  const half = (n: ProjectNode) => (owners.get(n.key)?.size ?? 0) * 2;
  const apart = new Set(
    all
      .filter((n) => n.category && n.link === 'apart')
      .map((n) => n.category + '|' + projectName(n.name)),
  );
  const matches = projectMatches(all, categories);
  // "They have the same name now" is asked instead of "only in some chronicles".
  const twins = new Set(matches.flatMap((m) => (m.category ? m.nodes.map((n) => n.key) : [])));
  const pending = extras.filter(
    (n) =>
      !n.link &&
      !twins.has(n.key) &&
      half(n) <= required(byKey.get(n.category ?? '')).ids.length &&
      !apart.has(n.category + '|' + projectName(n.name)),
  );
  return { data, nodes: all, categories, extras, pending, matches };
}

export function projectOverlap(candidate: ProjectSource, others: ProjectSource[]) {
  const keys = (o: ProjectSource) =>
    o.items.map((c) => ({
      name: c.name,
      key: JSON.stringify([c.action ?? 'continuous', projectName(c.name)]),
      codes: splitCategoryObservables(c).stateObservables.map((i) => ({
        name: i.name,
        key: projectName(i.name),
      })),
    }));
  const union = new Map<string, Set<string>>();
  const labels = new Map<string, string>();
  const codeLabels = new Map<string, string>();
  for (const c of others.flatMap(keys)) {
    const set = union.get(c.key) ?? new Set<string>();
    labels.set(c.key, labels.get(c.key) ?? c.name);
    for (const x of c.codes) {
      set.add(x.key);
      codeLabels.set(c.key + x.key, codeLabels.get(c.key + x.key) ?? x.name);
    }
    union.set(c.key, set);
  }
  const mine = keys(candidate);
  const common = mine
    .filter((c) => c.codes.some((x) => union.get(c.key)?.has(x.key)))
    .map((c) => c.name);
  // Names present only in the candidate, and names it lacks.
  const extra: string[] = [];
  const missing: string[] = [];
  const own = new Set(mine.map((c) => c.key));
  for (const c of mine) {
    const theirs = union.get(c.key);
    if (!theirs) extra.push(c.name);
    else for (const x of c.codes) if (!theirs.has(x.key)) extra.push(x.name);
  }
  for (const [key, theirs] of union) {
    if (!own.has(key)) missing.push(required(labels.get(key)));
    else {
      const mineCodes = new Set(mine.find((c) => c.key === key)?.codes.map((x) => x.key));
      for (const code of theirs)
        if (!mineCodes.has(code)) missing.push(required(codeLabels.get(key + code)));
    }
  }
  return {
    common,
    same:
      mine.length === union.size &&
      mine.every(
        (c) =>
          union.get(c.key)?.size === c.codes.length &&
          c.codes.every((x) => union.get(c.key)?.has(x.key)),
      ),
    extra,
    missing,
    differences: [...new Set([...extra, ...missing])],
  };
}
