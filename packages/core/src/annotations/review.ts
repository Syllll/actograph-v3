/**
 * Relire les annotations : noms donnés aux formes et aux couleurs, synthèse
 * écrite par l'utilisateur, annotations masquées, liste rangée.
 */
import { resolveAnnotationStyle } from './style';
import type { AnnotationItem, AnnotationsLegend, AnnotationsResult, AnnotationsState } from './types';

/** Longueur de la synthèse et d'un nom de la légende. */
export const ANNOTATIONS_SUMMARY_MAX_LENGTH = 5000;
export const ANNOTATION_LEGEND_NAME_MAX_LENGTH = 40;

const written = (state: AnnotationsState, change: Partial<AnnotationsState>): AnnotationsResult => (
  state.readOnly ? { ok: false, error: 'read-only' } : { ok: true, state: { ...state, ...change } }
);

/** Synthèse de l'utilisateur, coupée à la longueur permise. */
export function setAnnotationsSummary(state: AnnotationsState, summary: string): AnnotationsResult {
  return written(state, { summary: summary.trim().slice(0, ANNOTATIONS_SUMMARY_MAX_LENGTH) });
}

/** Nomme une forme ou une couleur ; un nom vide rend le nom d'origine. */
export function setAnnotationLegendName(
  state: AnnotationsState,
  part: keyof AnnotationsLegend,
  id: string,
  name: string,
): AnnotationsResult {
  const names = { ...state.legend[part] };
  const clean = name.trim().slice(0, ANNOTATION_LEGEND_NAME_MAX_LENGTH);
  if (clean) names[id] = clean;
  else delete names[id];
  return written(state, { legend: { ...state.legend, [part]: names } });
}

/** Masque ou remontre des annotations : elles restent dans la chronique et dans la liste. */
export function setAnnotationsHidden(
  state: AnnotationsState,
  ids: Iterable<string>,
  hidden: boolean,
): AnnotationsResult {
  const wanted = new Set(ids);
  return written(state, {
    items: state.items.map((item) => {
      if (!wanted.has(item.id) || isAnnotationHidden(item) === hidden) return item;
      const { hidden: _previous, ...shown } = item;
      return (hidden ? { ...shown, hidden: true } : shown) as AnnotationItem;
    }),
  });
}

export const isAnnotationHidden = (item: { hidden?: unknown }): boolean => item.hidden === true;

export type AnnotationGrouping = 'time' | 'shape' | 'color';

export interface AnnotationGroup {
  /** Forme ou couleur commune ; `null` : liste d'un seul tenant. */
  key: string | null;
  items: AnnotationItem[];
}

/**
 * Annotations dans l'ordre du temps, d'un seul tenant ou par forme ou couleur.
 * Les groupes suivent leur première annotation.
 */
export function groupAnnotations(
  items: readonly AnnotationItem[],
  by: AnnotationGrouping,
): AnnotationGroup[] {
  const groups = new Map<string | null, AnnotationItem[]>();
  for (const item of [...items].sort((a, b) => a.at - b.at)) {
    const key = by === 'time' ? null : resolveAnnotationStyle(item)[by];
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups].map(([key, list]) => ({ key, items: list }));
}
