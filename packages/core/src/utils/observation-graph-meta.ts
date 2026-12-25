/**
 * Options générales du graphe et du protocole stockées dans les JSON existants
 * (`observations.meta`, `protocols.items[].meta`).
 *
 * Chaque lecture passe par un normaliseur qui renvoie la valeur historique
 * lorsque la clé est absente ou invalide : une chronique qui n'active aucune
 * option garde exactement le rendu et le comportement actuels.
 */

import { DisplayModeEnum } from '../enums';
import { isRecord } from './is-record';
import { utcMsFromCivil } from './observation-time-zone';

// ---------------------------------------------------------------------------
// Clés de `observation.meta`
// ---------------------------------------------------------------------------

export const OBSERVATION_META_KEYS = {
  graphTimeRange: 'graphTimeRange',
  graphAxisUnit: 'graphAxisUnit',
  graphAxisOrigin: 'graphAxisOrigin',
  graphFriezeHeight: 'graphFriezeHeight',
  graphFriezeLabels: 'graphFriezeLabels',
  categoryGroups: 'categoryGroups',
  readingsView: 'readingsView',
  endRequired: 'endRequired',
  newCategoryDefaults: 'newCategoryDefaults',
  pausesInStatistics: 'pausesInStatistics',
  sessionGapsInStatistics: 'sessionGapsInStatistics',
} as const;

/**
 * Place des pauses dans les statistiques (`meta.pausesInStatistics`) :
 * - `counted` (défaut) : le temps de pause fait partie de l'observation. Un
 *   état en cours continue pendant la pause, comme sur le graphe, et les
 *   pourcentages portent sur toute la durée ;
 * - `excluded` : le temps de pause est retiré des durées d'état et de la
 *   durée de référence des pourcentages.
 * Le même choix vaut pour les tableaux, les diagrammes et l'export.
 */
export const PAUSES_IN_STATISTICS = ['counted', 'excluded'] as const;
export type PausesInStatistics = (typeof PAUSES_IN_STATISTICS)[number];
export const DEFAULT_PAUSES_IN_STATISTICS: PausesInStatistics = 'counted';

/** `meta.pausesInStatistics` : `'counted'` si absent ou invalide. */
export function normalizePausesInStatistics(value: unknown): PausesInStatistics {
  return typeof value === 'string' && (PAUSES_IN_STATISTICS as readonly string[]).includes(value)
    ? (value as PausesInStatistics)
    : DEFAULT_PAUSES_IN_STATISTICS;
}

/** Vrai quand les statistiques de la chronique comptent le temps de pause. */
export function arePausesCountedInStatistics(meta: unknown): boolean {
  const value = isRecord(meta) ? meta[OBSERVATION_META_KEYS.pausesInStatistics] : undefined;
  return normalizePausesInStatistics(value) === 'counted';
}

/**
 * Place du temps entre deux séances (`meta.sessionGapsInStatistics`), d'une Fin
 * au Début suivant :
 * - `counted` (défaut) : il fait partie de la durée de référence, sans être
 *   attribué à aucun état (« Non renseigné ») ;
 * - `excluded` : les pourcentages portent sur les seules séances.
 * Aucun état ne dure entre deux séances : ses durées ne changent jamais.
 */
export const SESSION_GAPS_IN_STATISTICS = ['counted', 'excluded'] as const;
export type SessionGapsInStatistics = (typeof SESSION_GAPS_IN_STATISTICS)[number];

/** Vrai quand les statistiques de la chronique comptent le temps entre les séances. */
export function areSessionGapsCountedInStatistics(meta: unknown): boolean {
  const value = isRecord(meta) ? meta[OBSERVATION_META_KEYS.sessionGapsInStatistics] : undefined;
  return value !== 'excluded';
}

/**
 * Relevé Fin obligatoire (`meta.endRequired`), écrit à la création de toute
 * chronique en saisie manuelle : sans lui, on ne peut pas savoir quand elle
 * s'arrête. Une clé absente vaut `false` : les chroniques plus anciennes
 * gardent leurs statistiques jusqu'au dernier relevé. Une observation en
 * direct n'est jamais concernée, même en pause : sa fin est l'heure courante.
 */
export function isEndRequired(meta: unknown): boolean {
  return isRecord(meta) && meta.entryMode === 'manual' && meta[OBSERVATION_META_KEYS.endRequired] === true;
}

/** Vue de la liste des relevés : relevés bruts (défaut) ou plages (début, fin, durée). */
export const READINGS_VIEWS = ['readings', 'ranges'] as const;
export type ReadingsView = (typeof READINGS_VIEWS)[number];
export const DEFAULT_READINGS_VIEW: ReadingsView = 'readings';

/** `meta.readingsView` : `'readings'` si absent ou invalide. */
export function normalizeReadingsView(value: unknown): ReadingsView {
  return typeof value === 'string' && (READINGS_VIEWS as readonly string[]).includes(value)
    ? (value as ReadingsView)
    : DEFAULT_READINGS_VIEW;
}

/** Réglages de départ d'une nouvelle catégorie continue (`meta.newCategoryDefaults`). */
export interface NewCategoryDefaults {
  explicitEnd: boolean;
  /** `null` : mode de tracé habituel. */
  displayMode: DisplayModeEnum | null;
}

/** Modes de tracé d'une catégorie continue qui ne demandent aucune cible. */
const NEW_CATEGORY_DISPLAY_MODES: readonly unknown[] = [DisplayModeEnum.Normal, DisplayModeEnum.Frieze];

/** Lit `meta.newCategoryDefaults` ; sans la clé, une nouvelle catégorie est créée telle quelle. */
export function normalizeNewCategoryDefaults(meta: unknown): NewCategoryDefaults {
  const value = isRecord(meta) ? meta[OBSERVATION_META_KEYS.newCategoryDefaults] : null;
  const source = isRecord(value) ? value : {};
  return {
    explicitEnd: source.explicitEnd === true,
    displayMode: NEW_CATEGORY_DISPLAY_MODES.includes(source.displayMode)
      ? (source.displayMode as DisplayModeEnum)
      : null,
  };
}

/** Plage de temps visible, normalisée en instants. */
export interface GraphTimeRange {
  start: Date;
  end: Date;
}

/** Forme persistée de `graphTimeRange` (ISO 8601). */
export interface GraphTimeRangeMeta {
  start: string;
  end: string;
}

export const GRAPH_AXIS_UNITS = ['auto', 'year', 'month', 'isoWeek', 'day'] as const;
export type GraphAxisUnit = (typeof GRAPH_AXIS_UNITS)[number];
export const DEFAULT_GRAPH_AXIS_UNIT: GraphAxisUnit = 'auto';

export const GRAPH_FRIEZE_LABEL_MODES = ['off', 'auto', 'inside'] as const;
export type GraphFriezeLabelMode = (typeof GRAPH_FRIEZE_LABEL_MODES)[number];
export const DEFAULT_GRAPH_FRIEZE_LABELS: GraphFriezeLabelMode = 'off';

/** Hauteur historique d'une frise (px), alignée sur `Y_AXIS_LAYOUT.FRIEZE_HEIGHT`. */
export const DEFAULT_GRAPH_FRIEZE_HEIGHT = 40;
export const MIN_GRAPH_FRIEZE_HEIGHT = 12;
export const MAX_GRAPH_FRIEZE_HEIGHT = 80;

export interface CategoryGroupMeta {
  name: string;
  showTitle: boolean;
}

/** Options du graphe lues depuis `observation.meta`, toutes normalisées. */
export interface ObservationGraphOptions {
  graphTimeRange: GraphTimeRange | null;
  graphAxisUnit: GraphAxisUnit;
  graphAxisOrigin: string | null;
  graphFriezeHeight: number;
  graphFriezeLabels: GraphFriezeLabelMode;
  categoryGroups: CategoryGroupMeta[];
}

type MetaLike = Record<string, unknown> | null | undefined;

function toValidDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? new Date(value.getTime()) : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value);
  }
  return null;
}

/**
 * Plage visible : `null` (tout afficher) si absente, mal formée, ou de largeur
 * nulle ou négative. Les bornes de données ne sont pas connues ici : le moteur
 * graphique ramène la plage dans les données.
 */
export function normalizeGraphTimeRange(value: unknown): GraphTimeRange | null {
  if (!isRecord(value)) return null;
  const start = toValidDate(value.start);
  const end = toValidDate(value.end);
  if (!start || !end) return null;
  if (end.getTime() <= start.getTime()) return null;
  return { start, end };
}

/** Forme persistable d'une plage ; `null` pour « tout afficher ». */
export function serializeGraphTimeRange(
  range: { start: Date | string | number; end: Date | string | number } | null | undefined,
): GraphTimeRangeMeta | null {
  if (!range) return null;
  const normalized = normalizeGraphTimeRange(range);
  if (!normalized) return null;
  return {
    start: normalized.start.toISOString(),
    end: normalized.end.toISOString(),
  };
}

export function normalizeGraphAxisUnit(value: unknown): GraphAxisUnit {
  return typeof value === 'string' && (GRAPH_AXIS_UNITS as readonly string[]).includes(value)
    ? (value as GraphAxisUnit)
    : DEFAULT_GRAPH_AXIS_UNIT;
}

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Origine d'axe : date seule `YYYY-MM-DD` (interprétée dans le fuseau de la
 * chronique par le moteur) ou instant ISO. `null` = borne de début actuelle.
 */
export function normalizeGraphAxisOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const dateOnly = DATE_ONLY_PATTERN.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const probe = new Date(utcMsFromCivil({ year, month, day, hour: 0, minute: 0, second: 0, millisecond: 0 }));
    return probe.getUTCFullYear() === year &&
      probe.getUTCMonth() === month - 1 &&
      probe.getUTCDate() === day
      ? trimmed
      : null;
  }
  // Instant complet seulement (évite les chaînes ambiguës acceptées par Date).
  if (!/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return null;
  return toValidDate(trimmed) ? trimmed : null;
}

export function normalizeGraphFriezeHeight(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_GRAPH_FRIEZE_HEIGHT;
  }
  return Math.min(MAX_GRAPH_FRIEZE_HEIGHT, Math.max(MIN_GRAPH_FRIEZE_HEIGHT, value));
}

export function normalizeGraphFriezeLabels(value: unknown): GraphFriezeLabelMode {
  return typeof value === 'string' &&
    (GRAPH_FRIEZE_LABEL_MODES as readonly string[]).includes(value)
    ? (value as GraphFriezeLabelMode)
    : DEFAULT_GRAPH_FRIEZE_LABELS;
}

/**
 * Groupes de catégories dans l'ordre d'affichage. Les entrées invalides et
 * les doublons de nom (après `trim`) sont ignorés ; `showTitle` vaut `true`
 * par défaut.
 */
export function normalizeCategoryGroups(value: unknown): CategoryGroupMeta[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const groups: CategoryGroupMeta[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.name !== 'string') continue;
    const name = entry.name.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    groups.push({ name, showTitle: entry.showTitle !== false });
  }
  return groups;
}

/** Lit toutes les options du graphe depuis `observation.meta`. */
export function normalizeObservationGraphOptions(meta: MetaLike): ObservationGraphOptions {
  const source = isRecord(meta) ? meta : {};
  return {
    graphTimeRange: normalizeGraphTimeRange(source[OBSERVATION_META_KEYS.graphTimeRange]),
    graphAxisUnit: normalizeGraphAxisUnit(source[OBSERVATION_META_KEYS.graphAxisUnit]),
    graphAxisOrigin: normalizeGraphAxisOrigin(source[OBSERVATION_META_KEYS.graphAxisOrigin]),
    graphFriezeHeight: normalizeGraphFriezeHeight(source[OBSERVATION_META_KEYS.graphFriezeHeight]),
    graphFriezeLabels: normalizeGraphFriezeLabels(source[OBSERVATION_META_KEYS.graphFriezeLabels]),
    categoryGroups: normalizeCategoryGroups(source[OBSERVATION_META_KEYS.categoryGroups]),
  };
}

// ---------------------------------------------------------------------------
// Clés de `protocol item.meta`
// ---------------------------------------------------------------------------

/** Rôle réservé de l'observable qui marque la fin explicite d'un état. */
export const STATE_END_OBSERVABLE_ROLE = 'stateEnd';

interface ItemWithMeta {
  meta?: Record<string, unknown> | null;
}

interface CategoryWithChildren<TChild extends ItemWithMeta> extends ItemWithMeta {
  children?: readonly TChild[] | null;
}

/** Vrai pour l'observable réservé de fin d'état (`meta.role = 'stateEnd'`). */
export function isStateEndObservable(item: unknown): boolean {
  const meta = isRecord(item) ? item.meta : undefined;
  return isRecord(meta) && meta.role === STATE_END_OBSERVABLE_ROLE;
}

/** Observable de fin d'une catégorie, ou `null` s'il n'existe pas. */
export function getStateEndObservable<TChild extends ItemWithMeta>(
  category: CategoryWithChildren<TChild> | null | undefined,
): TChild | null {
  const children = category?.children;
  if (!children) return null;
  return children.find((child) => isStateEndObservable(child)) ?? null;
}

/** Vrai si la catégorie demande une fin explicite (`meta.explicitEnd = true`). */
export function hasExplicitStateEnd(category: ItemWithMeta | null | undefined): boolean {
  const meta = category?.meta;
  return isRecord(meta) && meta.explicitEnd === true;
}

/** Nom du groupe d'une catégorie (`meta.group`), ou `null` hors groupe. */
export function getCategoryGroup(category: ItemWithMeta | null | undefined): string | null {
  const meta = category?.meta;
  if (!isRecord(meta) || typeof meta.group !== 'string') return null;
  const name = meta.group.trim();
  return name ? name : null;
}

/** Préfixe du nom de l'observable réservé de fin d'état. */
export const STATE_END_OBSERVABLE_PREFIX = 'Fin · ';

/**
 * Nom de l'observable de fin d'une catégorie : « Fin · <catégorie> », suffixé
 * « (2) », « (3) »… s'il est déjà porté par un autre observable du protocole
 * (un relevé ne désigne un observable que par son nom).
 */
export function buildStateEndObservableName(
  categoryName: string,
  takenNames: Iterable<string>,
): string {
  const base = `${STATE_END_OBSERVABLE_PREFIX}${categoryName.trim()}`;
  const taken = new Set(takenNames);
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base} (${index})`)) index += 1;
  return `${base} (${index})`;
}

/**
 * Catégorie dont `observableName` est l'observable de fin d'état, ou `null`
 * (relevé ordinaire).
 */
export function findStateEndCategory<TCategory extends CategoryWithChildren<ItemWithMeta & { name?: string }>>(
  categories: readonly TCategory[] | null | undefined,
  observableName: string | null | undefined,
): TCategory | null {
  if (!categories || !observableName) return null;
  return categories.find((category) =>
    getStateEndObservable(category)?.name === observableName) ?? null;
}

/**
 * Liste `categoryGroups` synchronisée avec les catégories : un groupe sans
 * catégorie disparaît, un groupe porté par une catégorie mais absent de la
 * liste est ajouté à la fin (titre affiché), dans l'ordre du protocole.
 */
export function syncCategoryGroups(
  groups: unknown,
  categories: readonly ItemWithMeta[] | null | undefined,
): CategoryGroupMeta[] {
  const used: string[] = [];
  for (const category of categories ?? []) {
    const group = getCategoryGroup(category);
    if (group && !used.includes(group)) used.push(group);
  }
  const synced = normalizeCategoryGroups(groups).filter((group) => used.includes(group.name));
  for (const name of used) {
    if (!synced.some((group) => group.name === name)) synced.push({ name, showTitle: true });
  }
  return synced;
}

/**
 * Renomme un groupe dans la liste `categoryGroups` en gardant sa place et son
 * titre. Si le nouveau nom existe déjà, les deux groupes fusionnent sous
 * l'entrée existante.
 */
export function renameCategoryGroupInList(
  groups: unknown,
  from: string,
  to: string,
): CategoryGroupMeta[] {
  const source = from.trim();
  const target = to.trim();
  const normalized = normalizeCategoryGroups(groups);
  if (!source || !target || source === target) return normalized;
  const targetExists = normalized.some((group) => group.name === target);
  return normalized.flatMap((group) => {
    if (group.name !== source) return [group];
    return targetExists ? [] : [{ ...group, name: target }];
  });
}
