/**
 * Lignes visées par les annotations, retrouvées dans le protocole par
 * identifiant puis par nom.
 */
import { ProtocolItemTypeEnum } from '../enums';
import type { IProtocolItem } from '../types/protocol.types';
import {
  coveredRows, isAnnotationOffset, isAnnotationRow, resolveAnnotationShow, truncateAnnotationText,
} from './read-write';
import { isAnnotationHidden } from './review';
import { resolveAnnotationStyle } from './style';
import type { AnnotationItem, AnnotationRow, AnnotationsState, CoveredRow, ResolvedAnnotation } from './types';

const DEFAULT_Y_RATIO = 0.5;

function listCategories(items: readonly IProtocolItem[]): IProtocolItem[] {
  return items.flatMap((item) =>
    item.type === ProtocolItemTypeEnum.Category ? [item, ...listCategories(item.children ?? [])] : [],
  );
}

interface FoundRow {
  category: IProtocolItem;
  observable?: IProtocolItem;
}

function findRow(row: AnnotationRow, categories: readonly IProtocolItem[]): FoundRow | null {
  const findObservable = (category: IProtocolItem): IProtocolItem | undefined => {
    const observables = (category.children ?? []).filter(
      (child) => child.type === ProtocolItemTypeEnum.Observable,
    );
    return (
      observables.find((child) => child.id === row.observableId) ??
      observables.find((child) => child.name === row.observable)
    );
  };
  const namesakes = categories.filter((item) => item.name === row.category);
  // Entre catégories homonymes, celle qui contient l'observable visé.
  const category =
    categories.find((item) => item.id === row.categoryId) ??
    namesakes.find(findObservable) ??
    namesakes[0];
  return category ? { category, observable: findObservable(category) } : null;
}

/** La ligne avec les identifiants et les noms du protocole ; la même si rien ne change ou si elle est introuvable. */
function reconcileRow(row: AnnotationRow, categories: readonly IProtocolItem[]): AnnotationRow {
  const found = findRow(row, categories);
  if (!found) return row;
  const { category, observable } = found;
  const next: AnnotationRow = { ...row, categoryId: category.id, category: category.name };
  if (observable) {
    next.observableId = observable.id;
    next.observable = observable.name;
  }
  const keys = ['categoryId', 'category', 'observableId', 'observable'] as const;
  return keys.every((key) => next[key] === row[key]) ? row : next;
}

/**
 * Met les identifiants et les noms des lignes en accord avec le protocole. Une
 * ligne introuvable reste telle quelle.
 */
export function reconcileAnnotationRows(
  state: AnnotationsState,
  protocol: readonly IProtocolItem[],
): { state: AnnotationsState; changed: boolean } {
  if (state.readOnly) return { state, changed: false };
  const categories = listCategories(protocol);
  let changed = false;
  const items = state.items.map((item): AnnotationItem => {
    const row = item.row && reconcileRow(item.row, categories);
    const rows = Array.isArray(item.rows)
      ? item.rows.map((other) => (isAnnotationRow(other) ? reconcileRow(other, categories) : other))
      : undefined;
    const sameRows = !rows || rows.every((other, index) => other === item.rows![index]);
    if (row === item.row && sameRows) return item;
    changed = true;
    return { ...item, ...(row ? { row } : {}), ...(rows ? { rows } : {}) };
  });
  return changed ? { state: { ...state, items }, changed } : { state, changed };
}

/**
 * Vrai si la zone prend la hauteur de lignes. Une flèche posée à une hauteur
 * libre (`offset`) garde la sienne ; une bande n'en a pas d'autre.
 */
function coversRows(item: AnnotationItem): boolean {
  const freeHeight = resolveAnnotationStyle(item).shape !== 'band' && isAnnotationOffset(item.offset);
  return coveredRows(item).length > 0 && !freeHeight;
}

const isObservableGone = (row: AnnotationRow, found: FoundRow): boolean =>
  !found.observable && Boolean(row.observable ?? row.observableId);

/** Lignes couvertes qui existent encore, sans doublon. Sans aucune, un observable disparu laisse sa catégorie. */
function resolveCoveredRows(item: AnnotationItem, categories: readonly IProtocolItem[]): CoveredRow[] {
  const rows = coveredRows(item).flatMap((row) => {
    const match = findRow(row, categories);
    return match ? [{ match, gone: isObservableGone(row, match) }] : [];
  });
  const present = rows.filter(({ gone }) => !gone);
  const found = new Map<string, CoveredRow>();
  for (const { match: { category, observable } } of present.length ? present : rows) {
    const covered = { categoryId: category.id, ...(observable ? { observableName: observable.name } : {}) };
    found.set(JSON.stringify(covered), covered);
  }
  return [...found.values()];
}

/** Lignes couvertes introuvables dans le protocole : à garder quand la zone change de hauteur. */
export function missingCoveredRows(item: AnnotationItem, protocol: readonly IProtocolItem[]): AnnotationRow[] {
  const categories = listCategories(protocol);
  return coveredRows(item).filter((row) => {
    const found = findRow(row, categories);
    return !found || isObservableGone(row, found);
  });
}

/**
 * Annotations affichables. Celles qui sont masquées ou dont la catégorie n'existe
 * plus sont omises ; un observable disparu laisse l'annotation sur sa catégorie. Une zone
 * reste tant qu'une des catégories qu'elle couvre existe. Une valeur
 * absente ou non comprise (affichage, hauteur, décalage, texte trop long) est
 * remplacée ici par sa valeur de repli, jamais dans l'annotation enregistrée.
 */
export function resolveAnnotationsForGraph(
  state: AnnotationsState,
  protocol: readonly IProtocolItem[],
): ResolvedAnnotation[] {
  const categories = listCategories(protocol);
  return state.items.flatMap((item) => {
    if (isAnnotationHidden(item)) return [];
    const resolved: ResolvedAnnotation = {
      id: item.id,
      kind: item.kind,
      atMs: item.at,
      text: truncateAnnotationText(item.text),
      show: resolveAnnotationShow(item.show),
      offset: isAnnotationOffset(item.offset) ? { dx: item.offset.dx, dy: item.offset.dy } : { dx: 0, dy: 0 },
      ...resolveAnnotationStyle(item),
    };
    if (item.kind === 'zone') resolved.toMs = item.to;
    if (item.kind === 'zone' && coversRows(item)) {
      const rows = resolveCoveredRows(item, categories);
      if (!rows.length) return [];
      return [{ ...resolved, ...rows[0]!, rows }];
    }
    if (item.row) {
      const found = findRow(item.row, categories);
      if (!found) return [];
      resolved.categoryId = found.category.id;
      if (found.observable) resolved.observableName = found.observable.name;
    } else {
      resolved.yRatio = Math.min(1, Math.max(0, Number.isFinite(item.y) ? (item.y as number) : DEFAULT_Y_RATIO));
    }
    return [resolved];
  });
}
