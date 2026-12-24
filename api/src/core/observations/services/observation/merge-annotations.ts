import {
  ANNOTATIONS_META_KEY,
  IProtocolItem,
  mergeAnnotations,
  readAnnotations,
  reconcileAnnotationRows,
  writeAnnotations,
} from '@actograph/core';

/**
 * `meta` de la chronique fusionnée : les annotations des sources, ou `undefined`
 * s'il n'y en a aucune. La fusion ne décale pas les relevés, les annotations
 * gardent donc leurs instants. Une ligne est retrouvée par la correspondance des
 * identifiants, à défaut par son nom.
 */
export function mergeAnnotationsMeta(
  sources: Array<{
    meta: unknown;
    items: IProtocolItem[];
    /** Identifiants de la source → identifiants du protocole fusionné. */
    itemIds: ReadonlyMap<string, string>;
  }>,
  mergedItems: IProtocolItem[],
): Record<string, unknown> | undefined {
  const merged = mergeAnnotations(
    sources.map(({ meta, items, itemIds }) => ({
      // Identifiants et noms de la source à jour, pour trouver leur correspondance.
      state: reconcileAnnotationRows(readAnnotations(meta), items).state,
      itemIds,
    })),
  );
  if (!merged.items.length && !merged.opaque.length) return undefined;
  const { state } = reconcileAnnotationRows(merged, mergedItems);
  return { [ANNOTATIONS_META_KEY]: writeAnnotations(state) };
}
