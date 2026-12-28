/**
 * Lignes visées par les annotations, retrouvées dans le protocole par
 * identifiant puis par nom.
 */
import { ProtocolItemTypeEnum } from '../enums';
import type { IProtocolItem } from '../types/protocol.types';
import { isAnnotationOffset, resolveAnnotationShow, truncateAnnotationText } from './read-write';
import { isAnnotationHidden } from './review';
import { resolveAnnotationStyle } from './style';
import type { AnnotationItem, AnnotationRow, AnnotationsState, ResolvedAnnotation } from './types';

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
    const found = item.row && findRow(item.row, categories);
    if (!item.row || !found) return item;
    const { category, observable } = found;
    const row: AnnotationRow = { ...item.row, categoryId: category.id, category: category.name };
    if (observable) {
      row.observableId = observable.id;
      row.observable = observable.name;
    }
    const keys = ['categoryId', 'category', 'observableId', 'observable'] as const;
    if (keys.every((key) => row[key] === item.row?.[key])) return item;
    changed = true;
    return { ...item, row };
  });
  return changed ? { state: { ...state, items }, changed } : { state, changed };
}

/**
 * Annotations affichables. Celles qui sont masquées ou dont la catégorie n'existe
 * plus sont omises ; un observable disparu laisse l'annotation sur sa catégorie. Une valeur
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
