import {
  ANNOTATION_COLORS,
  ANNOTATION_LEGEND_NAME_MAX_LENGTH,
  ANNOTATION_SHAPES,
  ANNOTATIONS_SUMMARY_MAX_LENGTH,
  isAnnotationHidden,
  readAnnotations,
  resolveAnnotationStyle,
} from '@actograph/core';
import type { Clock } from './times';
import { timeFields } from './times';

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
      text: item.text,
      ...resolveAnnotationStyle(item),
      ...(isAnnotationHidden(item) && { hidden: true }),
    }));
}

/** Parties de la légende et identifiants qu'elles nomment. */
const LEGEND_IDS = {
  shapes: Object.values(ANNOTATION_SHAPES).flat() as string[],
  colors: ANNOTATION_COLORS as readonly string[],
};

/**
 * Synthèse de l'utilisateur et noms de sa légende, seulement s'il en a écrit.
 * Bornés : une valeur venue d'un fichier ne doit pas évincer le reste.
 */
export function describeAnnotationTexts(meta: unknown): {
  summary?: string;
  summaryTruncated?: true;
  legend?: Record<string, Record<string, string>>;
} {
  const { summary, legend } = readAnnotations(meta);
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
    ...(summary && {
      summary: summary.slice(0, ANNOTATIONS_SUMMARY_MAX_LENGTH),
    }),
    ...(summary.length > ANNOTATIONS_SUMMARY_MAX_LENGTH && {
      summaryTruncated: true as const,
    }),
    ...(parts.length && { legend: Object.fromEntries(parts) }),
  };
}
