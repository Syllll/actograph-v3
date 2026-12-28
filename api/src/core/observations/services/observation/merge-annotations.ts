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
 * `meta` de la chronique fusionnée : les annotations des sources, leur synthèse
 * et leur légende, ou `undefined` s'il n'y a rien. Elles suivent les relevés de leur source quand la fusion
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
  const { state } = reconcileAnnotationRows(merged, mergedItems);
  const written = writeAnnotations(state);
  // Une synthèse ou une légende sans annotation est gardée elle aussi.
  const empty = !merged.items.length && !merged.opaque.length;
  if (empty && !written.summary && !written.legend) return undefined;
  return { [ANNOTATIONS_META_KEY]: written };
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
