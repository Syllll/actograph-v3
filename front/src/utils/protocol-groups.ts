/**
 * Logique pure de la page Protocole pour les groupes de catégories et la fin
 * explicite des états. Aucun accès réseau ni état Vue ici.
 *
 * Sans aucun groupe, l'ordre d'affichage est exactement l'ordre du protocole :
 * la page garde son rendu historique.
 */
import {
  getCategoryGroup,
  isStateEndObservable,
  normalizeCategoryGroups,
  syncCategoryGroups,
  type CategoryGroupMeta,
} from '@actograph/core';

interface ItemLike {
  id?: string;
  name?: string;
  type?: string;
  meta?: Record<string, unknown> | null;
}

interface CategoryLike extends ItemLike {
  children?: readonly ItemLike[] | null;
}

interface ReadingLike {
  type?: string;
  name?: string;
}

/** Valeur de `ReadingTypeEnum.DATA` (évite d'importer les services ici). */
const DATA_READING_TYPE = 'data';

/** Vrai si au moins une catégorie porte un groupe (`meta.group`). */
export function hasAnyCategoryGroup(
  categories: readonly ItemLike[] | null | undefined,
): boolean {
  return (categories ?? []).some((category) => getCategoryGroup(category) !== null);
}

export interface CategoryGroupSection<TCategory> {
  /** `null` pour la section des catégories sans groupe. */
  group: CategoryGroupMeta | null;
  categories: TCategory[];
}

/**
 * Sections d'affichage : d'abord les catégories sans groupe (ordre du
 * protocole), puis chaque groupe dans l'ordre de `groups`. Un groupe porté par
 * une catégorie mais absent de `groups` est ajouté à la fin (ordre du
 * protocole). Les sections vides sont omises.
 */
export function buildCategoryGroupSections<TCategory extends ItemLike>(
  categories: readonly TCategory[] | null | undefined,
  groups: unknown,
): CategoryGroupSection<TCategory>[] {
  const list = categories ?? [];
  const ordered = syncCategoryGroups(groups, list);
  const sections: CategoryGroupSection<TCategory>[] = [];
  const ungrouped = list.filter((category) => getCategoryGroup(category) === null);
  if (ungrouped.length > 0) {
    sections.push({ group: null, categories: ungrouped });
  }
  for (const group of ordered) {
    const members = list.filter((category) => getCategoryGroup(category) === group.name);
    if (members.length > 0) {
      sections.push({ group, categories: members });
    }
  }
  return sections;
}

/**
 * Sections du tiroir de personnalisation, dans l'ordre du graphe : sans aucun
 * groupe, une seule section sans titre dans l'ordre du protocole (rendu
 * historique) ; sinon les catégories sans groupe, puis chaque groupe.
 */
export function drawerCategorySections<TCategory extends ItemLike>(
  categories: readonly TCategory[] | null | undefined,
  groups: unknown,
): CategoryGroupSection<TCategory>[] {
  const list = (categories ?? []).filter((item) => item.type === undefined || item.type === 'category');
  if (!hasAnyCategoryGroup(list)) {
    return list.length > 0 ? [{ group: null, categories: [...list] }] : [];
  }
  return buildCategoryGroupSections(list, groups);
}

/** Catégories dans l'ordre d'affichage (sections mises bout à bout). */
export function orderCategoriesForDisplay<TCategory extends ItemLike>(
  categories: readonly TCategory[] | null | undefined,
  groups: unknown,
): TCategory[] {
  if (!hasAnyCategoryGroup(categories)) {
    return [...(categories ?? [])];
  }
  return buildCategoryGroupSections(categories, groups).flatMap(
    (section) => section.categories,
  );
}

/**
 * Index (dans l'ordre du protocole) de la catégorie voisine de la même
 * section (même groupe, ou toutes deux sans groupe), ou -1.
 *
 * Déplacer une catégorie à cet index ne change pas l'ordre relatif des
 * catégories des autres sections : seules les deux voisines s'échangent à
 * l'écran.
 */
export function findSectionNeighborIndex(
  categories: readonly ItemLike[] | null | undefined,
  categoryId: string,
  direction: -1 | 1,
): number {
  const list = categories ?? [];
  const index = list.findIndex((category) => category.id === categoryId);
  if (index === -1) return -1;
  const group = getCategoryGroup(list[index]);
  for (let i = index + direction; i >= 0 && i < list.length; i += direction) {
    if (getCategoryGroup(list[i]) === group) return i;
  }
  return -1;
}

/** Vrai si deux catégories sont dans la même section d'affichage. */
export function isSameCategorySection(
  a: ItemLike | null | undefined,
  b: ItemLike | null | undefined,
): boolean {
  return getCategoryGroup(a) === getCategoryGroup(b);
}

/** Déplace un groupe d'un cran (-1 = vers le haut). Liste inchangée en bord. */
export function moveCategoryGroup(
  groups: unknown,
  name: string,
  direction: -1 | 1,
): CategoryGroupMeta[] {
  const list = normalizeCategoryGroups(groups);
  const index = list.findIndex((group) => group.name === name);
  const target = index + direction;
  if (index === -1 || target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Affiche ou masque le titre d'un groupe sur le graphe. */
export function setCategoryGroupShowTitle(
  groups: unknown,
  name: string,
  showTitle: boolean,
): CategoryGroupMeta[] {
  return normalizeCategoryGroups(groups).map((group) =>
    group.name === name ? { ...group, showTitle } : group,
  );
}

/** Égalité stricte (ordre, noms, titres) de deux listes de groupes. */
export function areCategoryGroupsEqual(
  a: readonly CategoryGroupMeta[],
  b: readonly CategoryGroupMeta[],
): boolean {
  return (
    a.length === b.length &&
    a.every((group, index) =>
      group.name === b[index].name && group.showTitle === b[index].showTitle)
  );
}

/**
 * Noms de groupe proposés dans le champ « Groupe » : groupes utilisés par au
 * moins une catégorie, dans l'ordre d'affichage.
 */
export function listCategoryGroupNames(
  groups: unknown,
  categories: readonly ItemLike[] | null | undefined,
): string[] {
  return syncCategoryGroups(groups, categories).map((group) => group.name);
}

/**
 * `meta` d'une nouvelle catégorie saisie dans la page Protocole : groupe
 * facultatif et fin explicite (catégorie continue). La fin explicite n'est
 * écrite que cochée, ou décochée alors que la chronique la coche par défaut
 * (le choix de l'utilisatrice l'emporte). `null` quand il n'y a rien à poser.
 */
export function buildNewCategoryMeta(
  payload: { action?: string | null; group?: string | null; explicitEnd?: boolean },
  defaultExplicitEnd: boolean,
): Record<string, unknown> | null {
  const meta: Record<string, unknown> = {};
  const group = typeof payload.group === 'string' ? payload.group.trim() : '';
  if (group) meta.group = group;
  const continuous = payload.action !== 'discrete';
  const explicitEnd = continuous && payload.explicitEnd === true;
  if (explicitEnd || (continuous && defaultExplicitEnd)) meta.explicitEnd = explicitEnd;
  return Object.keys(meta).length > 0 ? meta : null;
}

/**
 * Vrai si modifier la catégorie renomme côté API des relevés : la catégorie a
 * un observable de fin et son nom change (« Fin · <catégorie> » suit le nom,
 * relevés compris). Les relevés locaux en attente doivent alors être
 * synchronisés avant l'appel, sinon ils garderaient l'ancien nom.
 */
export function categoryEditRenamesReadings(
  category: CategoryLike | null | undefined,
  nextName: string,
): boolean {
  if (!category || category.name === nextName) return false;
  return (category.children ?? []).some((child) => isStateEndObservable(child));
}

/**
 * Valeur de `meta.explicitEnd` à envoyer en modifiant une catégorie, ou
 * `undefined` si rien ne change. Un observable de fin resté sans fin explicite
 * (il avait des relevés à la désactivation) est signalé par `false` à chaque
 * enregistrement : l'API le retire dès qu'il n'a plus de relevé.
 */
export function explicitEndMetaChange(
  wasExplicitEnd: boolean,
  nextExplicitEnd: boolean,
  hasEndObservable: boolean,
): boolean | undefined {
  if (nextExplicitEnd !== wasExplicitEnd) return nextExplicitEnd;
  if (!nextExplicitEnd && hasEndObservable) return false;
  return undefined;
}

/** Nombre de relevés `DATA` portant le nom de l'observable de fin. */
export function countStateEndReadings(
  readings: readonly ReadingLike[] | null | undefined,
  endObservableName: string | null | undefined,
): number {
  if (!endObservableName) return 0;
  return (readings ?? []).filter(
    (reading) =>
      reading.type === DATA_READING_TYPE && reading.name === endObservableName,
  ).length;
}

/** Observables affichés dans l'arbre : sans l'observable réservé de fin. */
export function visibleObservables<TChild extends ItemLike>(
  children: readonly TChild[] | null | undefined,
): TChild[] {
  return (children ?? []).filter((child) => !isStateEndObservable(child));
}

/**
 * Index d'insertion (brut, parmi tous les enfants) d'un nouvel observable
 * pour qu'il apparaisse en dernier parmi les observables visibles, sans passer
 * derrière l'observable de fin quand celui-ci est en dernier.
 */
export function nextObservableInsertOrder(
  children: readonly ItemLike[] | null | undefined,
): number {
  const list = children ?? [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (!isStateEndObservable(list[i])) return i + 1;
  }
  const endIndex = list.findIndex((child) => isStateEndObservable(child));
  return endIndex === -1 ? list.length : endIndex;
}

export interface ObservableLocation {
  categoryId: string;
  /** Index brut parmi tous les enfants (celui qu'attend l'API). */
  index: number;
  /** Nombre brut d'enfants. */
  total: number;
  /** Index brut de l'observable visible précédent, ou -1. */
  previousIndex: number;
  /** Index brut de l'observable visible suivant, ou -1. */
  nextIndex: number;
}

/** Position d'un observable visible dans sa catégorie. */
export function locateObservable(
  categories: readonly CategoryLike[] | null | undefined,
  observableId: string,
): ObservableLocation | null {
  for (const category of categories ?? []) {
    if (category.type !== 'category' || !category.children || !category.id) continue;
    const children = category.children;
    const index = children.findIndex((child) => child.id === observableId);
    if (index === -1) continue;
    let previousIndex = -1;
    for (let i = index - 1; i >= 0; i -= 1) {
      if (!isStateEndObservable(children[i])) {
        previousIndex = i;
        break;
      }
    }
    let nextIndex = -1;
    for (let i = index + 1; i < children.length; i += 1) {
      if (!isStateEndObservable(children[i])) {
        nextIndex = i;
        break;
      }
    }
    return {
      categoryId: category.id,
      index,
      total: children.length,
      previousIndex,
      nextIndex,
    };
  }
  return null;
}

/** Observable visible d'une catégorie, par son nom (sans l'observable de fin). */
export function findObservableInCategory<TChild extends ItemLike>(
  categories: readonly (ItemLike & { children?: readonly TChild[] | null })[] | null | undefined,
  categoryId: string,
  name: string,
): TChild | null {
  const category = (categories ?? []).find((item) => item.id === categoryId);
  return visibleObservables(category?.children).find((child) => child.name === name) ?? null;
}

/**
 * Nom proposé pour un nouvel élément : `base`, sinon `base 2`, `base 3`…
 * le premier qui n'est pas déjà pris (comparaison sans casse ni espaces).
 */
export function nextAvailableName(base: string, taken: readonly (string | null | undefined)[]): string {
  const used = new Set(taken.map((name) => (name ?? '').trim().toLocaleLowerCase()));
  if (!used.has(base.trim().toLocaleLowerCase())) return base;
  for (let index = 2; ; index += 1) {
    const candidate = `${base} ${index}`;
    if (!used.has(candidate.toLocaleLowerCase())) return candidate;
  }
}
