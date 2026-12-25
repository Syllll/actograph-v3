import {
  normalizeCategoryGroups,
  renameCategoryGroupInList,
  syncCategoryGroups,
  type CategoryGroupMeta,
  type IProtocolItem,
} from '@actograph/core';
import { renameCategoryGroupInItems } from '@core/observations/services/protocol/rename-category-group';
import { categoriesOf, GROUPS_KEY, graphOrder } from '../category-groups';
import { quote, quoteList } from '../read/names';
import type { Problems } from './problems';
import { cleanName } from './text';

/**
 * Groupes d'un protocole en cours de modification. `items` est la liste du
 * brouillon, modifiée sur place.
 */
export class GroupsDraft {
  /**
   * Groupes dans l'ordre. Un groupe vidé y reste jusqu'à la fin de l'appel :
   * rempli de nouveau par une opération suivante, il garde sa place et son titre.
   */
  private list: CategoryGroupMeta[];

  /** `before` : le protocole enregistré, que rien ne modifie. */
  constructor(
    private readonly stored: unknown,
    private readonly before: readonly IProtocolItem[],
    private readonly items: IProtocolItem[],
  ) {
    this.list = syncCategoryGroups(stored, before);
  }

  /** Groupes qui ont au moins une catégorie. */
  live(): CategoryGroupMeta[] {
    return syncCategoryGroups(this.list, this.items);
  }

  /** À appeler après chaque opération : un nouveau groupe se place à la fin. */
  track(): void {
    const known = new Set(this.list.map(({ name }) => name));
    this.list.push(...this.live().filter(({ name }) => !known.has(name)));
  }

  /** Nom du groupe désigné, exact après `trim`, ou `undefined` si inconnu. */
  find(
    wanted: string,
    field: string,
    problems: Problems,
  ): CategoryGroupMeta | undefined {
    const live = this.live();
    const found =
      live.find(({ name }) => name === wanted.trim()) ??
      live.find(({ name }) => name === cleanName(wanted));
    if (found) return found;
    const names = live.map(({ name }) => name);
    const near = problems.suggest(wanted, names);
    problems.add({
      field,
      code: 'UNKNOWN_GROUP',
      message: `${field}: there is no group of categories named ${quote(
        wanted,
      )}. Groups: ${quoteList(names) || 'none'}.`,
      ...(near.length && { suggestions: near }),
    });
    return undefined;
  }

  /** Comme l'application : vers un nom déjà pris, les deux groupes fusionnent. */
  rename(from: string, to: string): void {
    const live = new Set(this.live().map(({ name }) => name));
    this.list = renameCategoryGroupInList(
      // Un groupe vidé dans cet appel ne compte plus comme existant.
      this.list.filter(({ name }) => name !== to || live.has(to)),
      from,
      to,
    );
    renameCategoryGroupInItems(this.items, from, to);
  }

  /** Rend le rang obtenu. */
  moveTo(group: string, position: number): number {
    const live = this.live();
    const others = live.filter(({ name }) => name !== group);
    const index = Math.min(position, others.length);
    others.splice(index, 0, ...live.filter(({ name }) => name === group));
    const placed = new Set(others.map(({ name }) => name));
    this.list = [
      ...others,
      ...this.list.filter(({ name }) => !placed.has(name)),
    ];
    return index;
  }

  showTitle(group: string, showTitle: boolean): void {
    this.list = this.list.map((known) =>
      known.name === group ? { ...known, showTitle } : known,
    );
  }

  /** Dissout le groupe et rend ses catégories, qui restent, sans groupe. */
  dissolve(group: string, warnings: string[]): IProtocolItem[] {
    const members = categoriesOf(this.items, group);
    for (const member of members) setCategoryGroup(member, null);
    this.list = this.list.filter(({ name }) => name !== group);
    this.clearTargets(group, warnings);
    return members;
  }

  /** Fin de l'appel : un groupe sans catégorie disparaît. */
  settle(warnings: string[]): void {
    const live = this.live();
    for (const { name } of this.list) {
      if (live.some((group) => group.name === name)) continue;
      warnings.push(
        `The group ${quote(
          name,
        )} has no category left, so it no longer exists.`,
      );
      this.clearTargets(name, warnings);
    }
    this.list = live;
  }

  /** Vrai si les catégories déjà là changent de rang sur le graphe. */
  reordered(): boolean {
    const after = graphOrder(this.list, this.items).map(({ id }) => id);
    const before = graphOrder(this.stored, this.before)
      .map(({ id }) => id)
      .filter((id) => after.includes(id));
    return after.filter((id) => before.includes(id)).join() !== before.join();
  }

  namesInOrder(): string[] {
    return graphOrder(this.list, this.items).map(({ name }) => name ?? '');
  }

  metaChange(): Record<string, unknown> {
    return groupsChange(this.stored, this.list, this.before, this.items);
  }

  /**
   * L'application garde la cible disparue et dessine sur tout le graphe : même
   * dessin ici, sans qu'un futur groupe du même nom la reprenne.
   */
  private clearTargets(group: string, warnings: string[]): void {
    for (const { name, graphPreferences } of this.items) {
      if (graphPreferences?.supportGroupName?.trim() !== group) continue;
      graphPreferences.supportGroupName = null;
      warnings.push(
        `${quote(name)} was drawn over the group ${quote(
          group,
        )}, which no longer exists: it is now drawn over the whole graph.`,
      );
    }
  }
}

/**
 * Clé à écrire dans `meta`, ou rien si l'application lit déjà `wanted`, avant
 * comme après la modification, et ne garde aucun groupe disparu.
 */
export function groupsChange(
  stored: unknown,
  wanted: unknown,
  before: readonly IProtocolItem[],
  after: readonly IProtocolItem[],
): Record<string, unknown> {
  const groups = syncCategoryGroups(wanted, after);
  const reads = (items: readonly IProtocolItem[]) =>
    JSON.stringify(syncCategoryGroups(stored, items)) ===
    JSON.stringify(groups);
  const stale = normalizeCategoryGroups(stored).some(
    ({ name }) => !groups.some((group) => group.name === name),
  );
  return reads(before) && reads(after) && !stale
    ? {}
    : { [GROUPS_KEY]: groups };
}

/** Null : hors de tout groupe, sans laisser de clé vide. */
export function setCategoryGroup(
  category: IProtocolItem,
  group: string | null,
): void {
  const meta = { ...category.meta };
  delete meta.group;
  if (group !== null) category.meta = { ...meta, group };
  else if (Object.keys(meta).length) category.meta = meta;
  else delete category.meta;
}
