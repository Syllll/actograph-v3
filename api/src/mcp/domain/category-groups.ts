/**
 * Groupes de catégories (« groupes », « grandes catégories » dans l'Atelier).
 * Une catégorie porte le nom de son groupe (`meta.group`) ; la chronique garde
 * l'ordre des groupes et l'affichage de leur titre (`meta.categoryGroups`).
 */
import {
  getCategoryGroup,
  OBSERVATION_META_KEYS,
  syncCategoryGroups,
  type CategoryGroupMeta,
  type IProtocolItem,
} from '@actograph/core';

export const GROUPS_KEY = OBSERVATION_META_KEYS.categoryGroups;

export interface CategoryGroupView extends CategoryGroupMeta {
  categories: string[];
}

export const categoriesOf = (
  items: readonly IProtocolItem[],
  group: string | null,
): IProtocolItem[] => items.filter((item) => getCategoryGroup(item) === group);

/** Groupes dans l'ordre du graphe, avec les noms de leurs catégories. */
export const describeGroups = (
  stored: unknown,
  items: readonly IProtocolItem[],
): CategoryGroupView[] =>
  syncCategoryGroups(stored, items).map((group) => ({
    ...group,
    categories: categoriesOf(items, group.name).map(({ name }) => name ?? ''),
  }));

/**
 * Catégories dans l'ordre du graphe : sans groupe d'abord, puis chaque groupe
 * (même règle que `buildCategoryGroupSections` et que l'axe du graphe).
 */
export const graphOrder = (
  stored: unknown,
  items: readonly IProtocolItem[],
): IProtocolItem[] => [
  ...categoriesOf(items, null),
  ...syncCategoryGroups(stored, items).flatMap(({ name }) =>
    categoriesOf(items, name),
  ),
];
