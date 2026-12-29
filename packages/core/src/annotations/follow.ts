/**
 * Annotations qui suivent les relevés quand ceux-ci changent.
 */
import { coveredRows } from './read-write';
import type {
  AnnotationItem,
  AnnotationObservableChange,
  AnnotationReadingMove,
  AnnotationsState,
} from './types';

/** Applique `update` à chaque annotation ; rendre la même signifie « inchangée ». */
function mapItems(
  state: AnnotationsState,
  update: (item: AnnotationItem) => AnnotationItem,
): { state: AnnotationsState; changed: boolean } {
  if (state.readOnly) return { state, changed: false };
  const items = state.items.map(update);
  const changed = items.some((item, index) => item !== state.items[index]);
  return changed ? { state: { ...state, items }, changed } : { state, changed };
}

/**
 * Les annotations de la catégorie posées exactement sur le relevé déplacé le
 * suivent. Une zone qui se retrouverait vide ou inversée ne bouge pas.
 */
export function followReadingMove(
  state: AnnotationsState,
  move: AnnotationReadingMove,
): { state: AnnotationsState; changed: boolean } {
  const { categoryId, fromMs, toMs } = move;
  return mapItems(state, (item) => {
    if (fromMs === toMs || !coveredRows(item).some((row) => row.categoryId === categoryId)) return item;
    const at = item.at === fromMs ? toMs : item.at;
    if (item.kind !== 'zone' || item.to === undefined) {
      return at === item.at ? item : { ...item, at };
    }
    const to = item.to === fromMs ? toMs : item.to;
    if ((at === item.at && to === item.to) || at >= to) return item;
    return { ...item, at, to };
  });
}

/**
 * Les annotations posées sur l'observable remplacé, dans l'intervalle
 * `[startMs, endMs)`, passent sur le nouveau. L'identifiant d'observable est
 * retiré : la réconciliation le retrouve par le nom. Une zone qui dit les lignes
 * qu'elle couvre (`rows`) ne vise pas un segment : elle ne bouge pas.
 */
export function followObservableChange(
  state: AnnotationsState,
  change: AnnotationObservableChange,
): { state: AnnotationsState; changed: boolean } {
  const { categoryId, from, to, startMs, endMs } = change;
  return mapItems(state, (item) => {
    const { row } = item;
    if (item.rows) return item;
    if (row?.categoryId !== categoryId || row.observable !== from || from === to) return item;
    if (item.at < startMs || (endMs !== null && item.at >= endMs)) return item;
    const next = { ...row, observable: to };
    delete next.observableId;
    return { ...item, row: next };
  });
}

/** Décale tous les instants. */
export function shiftAnnotations(state: AnnotationsState, deltaMs: number): AnnotationsState {
  return mapItems(state, (item) => {
    if (!deltaMs) return item;
    const shifted = { ...item, at: item.at + deltaMs };
    if (shifted.to !== undefined) shifted.to += deltaMs;
    return shifted;
  }).state;
}
