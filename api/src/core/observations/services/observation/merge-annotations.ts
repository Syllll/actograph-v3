import {
  ANNOTATIONS_META_KEY,
  type AnnotationsState,
  IProtocolItem,
  mergeAnnotations,
  readAnnotations,
  reconcileAnnotationRows,
  writeAnnotations,
} from '@actograph/core';

/**
 * `meta` de la chronique fusionnée : les annotations des sources, ou `undefined`
 * s'il n'y en a aucune. Elles suivent les relevés de leur source quand la fusion
 * les décale (`offsetMs`). Une ligne est retrouvée par la correspondance des
 * identifiants, à défaut par son nom.
 */
export function mergeAnnotationsMeta(
  sources: Array<{
    meta: unknown;
    items: IProtocolItem[];
    /** Identifiants de la source → identifiants du protocole fusionné. */
    itemIds: ReadonlyMap<string, string>;
    /** Décalage appliqué aux relevés de la source (ms). */
    offsetMs?: number;
  }>,
  mergedItems: IProtocolItem[],
): Record<string, unknown> | undefined {
  const merged = mergeAnnotations(
    sources.map(({ meta, items, itemIds, offsetMs = 0 }) => ({
      // Identifiants et noms de la source à jour, pour trouver leur correspondance.
      state: shiftAnnotations(
        reconcileAnnotationRows(readAnnotations(meta), items).state,
        offsetMs,
      ),
      itemIds,
    })),
  );
  if (!merged.items.length && !merged.opaque.length) return undefined;
  const { state } = reconcileAnnotationRows(merged, mergedItems);
  return { [ANNOTATIONS_META_KEY]: writeAnnotations(state) };
}

function shiftAnnotations(
  state: AnnotationsState,
  offsetMs: number,
): AnnotationsState {
  if (!offsetMs) return state;
  return {
    ...state,
    items: state.items.map((item) => ({
      ...item,
      at: item.at + offsetMs,
      ...(item.to === undefined ? {} : { to: item.to + offsetMs }),
    })),
  };
}
