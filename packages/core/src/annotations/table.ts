/**
 * Annotations en tableau, pour la feuille « Annotations » de l'export.
 */
import { coveredRows, resolveAnnotationShow } from './read-write';
import { isAnnotationHidden } from './review';
import { resolveAnnotationStyle } from './style';
import type { AnnotationItem, AnnotationsState } from './types';

/** Codes de colonnes, traduits par l'interface. Ajouter à la fin : l'import reconnaît la feuille à ses premiers titres. */
export const ANNOTATION_TABLE_COLUMNS = [
  'at',
  'to',
  'kind',
  'category',
  'observable',
  'text',
  'show',
  'shape',
  'color',
  'visible',
] as const;

/** Colonnes présentes depuis la première version de la feuille : elles suffisent à la reconnaître. */
export const ANNOTATION_TABLE_BASE_COLUMNS = ANNOTATION_TABLE_COLUMNS.slice(0, 7);

const listed = (names: ReadonlyArray<string | undefined>): string => [...new Set(names.filter(Boolean))].join(', ');

/** Catégories puis observables visés, tous ceux que couvre une zone. */
export function annotationRowNames(item: AnnotationItem): [categories: string, observables: string] {
  const rows = Array.isArray(item.rows) || !item.row ? coveredRows(item) : [item.row];
  return [listed(rows.map(({ category }) => category)), listed(rows.map(({ observable }) => observable))];
}

/** Ligne de titres puis une ligne par annotation, dans l'ordre chronologique. */
export function annotationsToTable(
  state: AnnotationsState,
  options: { formatTime(ms: number): string },
): string[][] {
  const rows = [...state.items]
    .sort((a, b) => a.at - b.at)
    .map((item) => [
      options.formatTime(item.at),
      item.kind === 'zone' && item.to !== undefined ? options.formatTime(item.to) : '',
      item.kind,
      ...annotationRowNames(item),
      item.text,
      item.kind === 'note' ? resolveAnnotationShow(item.show) : '',
      resolveAnnotationStyle(item).shape,
      resolveAnnotationStyle(item).color,
      isAnnotationHidden(item) ? 'no' : 'yes',
    ]);
  return [[...ANNOTATION_TABLE_COLUMNS], ...rows];
}
