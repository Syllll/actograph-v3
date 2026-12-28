/**
 * Annotations en tableau, pour la feuille « Annotations » de l'export.
 */
import { resolveAnnotationShow } from './read-write';
import { isAnnotationHidden } from './review';
import { resolveAnnotationStyle } from './style';
import type { AnnotationsState } from './types';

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
      item.row?.category ?? '',
      item.row?.observable ?? '',
      item.text,
      item.kind === 'note' ? resolveAnnotationShow(item.show) : '',
      resolveAnnotationStyle(item).shape,
      resolveAnnotationStyle(item).color,
      isAnnotationHidden(item) ? 'no' : 'yes',
    ]);
  return [[...ANNOTATION_TABLE_COLUMNS], ...rows];
}
