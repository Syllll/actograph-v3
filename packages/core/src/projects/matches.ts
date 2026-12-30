import { projectName } from './model';
import type { ProjectCategory, ProjectNode, ProjectProtocol } from './protocol';

type Counted = ProjectNode & { ids: number[] };

/** Several categories, or several observables of one category, that ActoGraph counts
 * apart though they may be the same thing. The user decides. */
export interface ProjectMatch {
  id: string;
  /** Same: one name, after a renaming. Similar: only accents, plural or punctuation
   * differ, or the categories have observables in common. */
  kind: 'same' | 'similar';
  /** Category of the observables. Null: these are categories. */
  category: string | null;
  /** The one present in the most chronicles first. */
  nodes: Counted[];
}

/** A name without case, accents, punctuation nor plural. */
export function looseProjectName(name: string) {
  return projectName(name)
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .map((word) => (word.length > 2 ? word.replace(/[sx]$/, '') : word))
    .join(' ');
}

/** Read once per version of the protocol: a window can compare hundreds of categories. */
const owned = new WeakMap<ProjectNode[], Map<string, Set<number>>>();

/** Chronicles of each line and of what is counted with it, second codings included. */
function chroniclesOf(nodes: ProjectNode[]) {
  const known = owned.get(nodes);
  if (known) return known;
  const result = new Map<string, Set<number>>();
  owned.set(nodes, result);
  for (const n of nodes) {
    const key = n.link && n.link !== 'apart' ? n.link : n.key;
    const ids = result.get(key) ?? new Set<number>();
    for (const s of n.sources) ids.add(s.observationId);
    result.set(key, ids);
  }
  return result;
}

/** Beyond this, only the names are compared: each category would be read with all the others. */
const COMPARED = 300;

export function projectMatches(nodes: ProjectNode[], categories: ProjectCategory[]) {
  const owners = chroniclesOf(nodes);
  const found: ProjectMatch[] = [];
  const taken = new Set<string>();
  /** Lines of one chronicle are different things: its author made both. */
  function gather(kind: ProjectMatch['kind'], list: Counted[], alike: (a: Counted, b: Counted) => boolean) {
    const sets: { nodes: Counted[]; ids: Set<number> }[] = [];
    for (const n of list) {
      // Kept apart by the user: never asked again.
      if (n.link || taken.has(n.key)) continue;
      const own = [...(owners.get(n.key) ?? [])];
      const set = sets.find(
        (x) => x.nodes.some((other) => alike(other, n)) && !own.some((id) => x.ids.has(id)),
      );
      if (set) {
        set.nodes.push(n);
        for (const id of own) set.ids.add(id);
      } else sets.push({ nodes: [n], ids: new Set(own) });
    }
    for (const set of sets) {
      if (set.nodes.length < 2) continue;
      for (const n of set.nodes) taken.add(n.key);
      set.nodes.sort((a, b) => b.ids.length - a.ids.length);
      found.push({
        id: [kind, ...set.nodes.map((n) => n.key)].join('|'),
        kind,
        category: set.nodes[0].category,
        nodes: set.nodes,
      });
    }
  }
  const same = (a: Counted, b: Counted) =>
    a.kind === b.kind && projectName(a.name) === projectName(b.name);
  gather('same', categories, same);
  const loose = new Map(categories.map((c) => [c.key, looseProjectName(c.name)]));
  const codes = new Map(
    categories.map((c) => [c.key, new Set(c.codes.map((n) => looseProjectName(n.name)))]),
  );
  const compared = categories.length <= COMPARED;
  gather('similar', categories, (a, b) => {
    if (a.kind !== b.kind) return false;
    const name = loose.get(a.key);
    if (name && name === loose.get(b.key)) return true;
    if (!compared) return false;
    const x = codes.get(a.key) ?? new Set();
    const y = codes.get(b.key) ?? new Set();
    const common = [...x].filter((c) => y.has(c)).length;
    // One name in common, such as "Other", says nothing unless it is all there is.
    return common > 1 || (common === 1 && Math.min(x.size, y.size) === 1);
  });
  for (const c of categories) gather('same', c.codes, same);
  return found;
}

/** Why two categories cannot be counted together, or null when they can. */
export function projectCategoryObstacle(
  protocol: Pick<ProjectProtocol, 'nodes' | 'categories'>,
  a: string,
  b: string,
): { reason: 'kind' } | { reason: 'chronicle'; observationIds: number[] } | null {
  const kind = (key: string) => protocol.categories.find((c) => c.key === key)?.kind;
  if (kind(a) !== kind(b)) return { reason: 'kind' };
  const owners = chroniclesOf(protocol.nodes);
  const other = owners.get(b) ?? new Set<number>();
  const observationIds = [...(owners.get(a) ?? [])].filter((id) => other.has(id));
  return observationIds.length ? { reason: 'chronicle', observationIds } : null;
}

/** What must be done again if a chronicle leaves the project and comes back later. */
export function projectRemovalLoss(
  protocol: Pick<ProjectProtocol, 'nodes' | 'data'>,
  observationId: number,
) {
  const member = protocol.data.members.find((m) => m.observationId === observationId);
  const targets = new Set(protocol.nodes.map((n) => n.link));
  return {
    groups: Object.keys(member?.values ?? {}).length > 0,
    // The others keep the decisions about the names they use too.
    names: protocol.nodes.some(
      (n) =>
        (n.link || targets.has(n.key)) && n.sources.every((s) => s.observationId === observationId),
    ),
  };
}
