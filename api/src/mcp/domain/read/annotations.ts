import {
  type AnnotationItem,
  ANNOTATION_COLORS,
  ANNOTATION_LEGEND_NAME_MAX_LENGTH,
  ANNOTATION_SHAPES,
  ANNOTATIONS_SUMMARY_MAX_LENGTH,
  coveredRows,
  isAnnotationHidden,
  isAnnotationOffset,
  readAnnotations,
  resolveAnnotationShow,
  resolveAnnotationStyle,
} from '@actograph/core';
import type { Clock } from './times';
import { timeFields } from './times';

/**
 * Place du cadre d'une note, ou hauteur libre d'une flèche, en pixels. Une zone
 * qui prend la hauteur de ses lignes n'en a pas.
 */
function offsetOf(item: AnnotationItem): {
  offset?: { dx?: number; dy: number };
} {
  const stored = isAnnotationOffset(item.offset) ? item.offset : null;
  if (item.kind === 'note') {
    return { offset: { dx: stored?.dx ?? 0, dy: stored?.dy ?? 0 } };
  }
  return stored && resolveAnnotationStyle(item).shape !== 'band'
    ? { offset: { dy: stored.dy } }
    : {};
}

/** Annotations du graphe, dans l'ordre du temps. */
export function describeAnnotations(
  meta: unknown,
  clock: Clock,
): Array<Record<string, unknown>> {
  return [...readAnnotations(meta).items]
    .sort((a, b) => a.at - b.at)
    .map((item) => ({
      id: item.id,
      kind: item.kind,
      at: timeFields(item.at, clock),
      ...(item.kind === 'zone' &&
        item.to !== undefined && { to: timeFields(item.to, clock) }),
      ...(item.row && {
        category: item.row.category,
        ...(item.row.observable && { observable: item.row.observable }),
      }),
      // `category` reste la première ligne, comme pour une version antérieure.
      ...(item.kind === 'zone' &&
        Array.isArray(item.rows) &&
        item.rows.length > 0 && {
          rows: coveredRows(item).map(({ category, observable }) => ({
            category,
            ...(observable && { observable }),
          })),
        }),
      text: item.text,
      ...(item.kind === 'note' && { show: resolveAnnotationShow(item.show) }),
      ...resolveAnnotationStyle(item),
      ...offsetOf(item),
      ...(isAnnotationHidden(item) && { hidden: true }),
    }));
}

/** Parties de la légende et identifiants qu'elles nomment. */
const LEGEND_IDS = {
  shapes: Object.values(ANNOTATION_SHAPES).flat() as string[],
  colors: ANNOTATION_COLORS as readonly string[],
};

/**
 * Annotations toutes masquées par l'utilisateur, sa synthèse et les noms de sa
 * légende, seulement s'il y a lieu.
 * Bornés : une valeur venue d'un fichier ne doit pas évincer le reste.
 */
export function describeAnnotationTexts(meta: unknown): {
  visible?: false;
  summary?: string;
  summaryTruncated?: true;
  legend?: Record<string, Record<string, string>>;
} {
  const { visible, summary, legend } = readAnnotations(meta);
  const parts = Object.entries(LEGEND_IDS).flatMap(([part, ids]) => {
    const names = Object.entries(legend[part as keyof typeof LEGEND_IDS])
      .filter(([id]) => ids.includes(id))
      .map(([id, name]) => [
        id,
        name.slice(0, ANNOTATION_LEGEND_NAME_MAX_LENGTH),
      ]);
    return names.length ? [[part, Object.fromEntries(names)]] : [];
  });
  return {
    ...(!visible && { visible: false as const }),
    ...(summary && {
      summary: summary.slice(0, ANNOTATIONS_SUMMARY_MAX_LENGTH),
    }),
    ...(summary.length > ANNOTATIONS_SUMMARY_MAX_LENGTH && {
      summaryTruncated: true as const,
    }),
    ...(parts.length && { legend: Object.fromEntries(parts) }),
  };
}
