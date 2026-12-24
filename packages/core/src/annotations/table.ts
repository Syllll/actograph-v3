/**
 * Annotations en tableau, pour la feuille « Annotations » de l'export.
 */
import { resolveAnnotationShow } from './read-write';
import type { AnnotationsState } from './types';

/** Codes de colonnes, traduits par l'interface. */
export const ANNOTATION_TABLE_COLUMNS = [
  'at',
  'to',
  'kind',
  'category',
  'observable',
  'text',
  'show',
] as const;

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
    ]);
  return [[...ANNOTATION_TABLE_COLUMNS], ...rows];
}
