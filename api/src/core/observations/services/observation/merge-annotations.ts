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
 * gardent donc leurs instants.
 */
export function mergeAnnotationsMeta(
  sources: Array<{ meta: unknown; items: IProtocolItem[] }>,
  mergedItems: IProtocolItem[],
): Record<string, unknown> | undefined {
  const merged = mergeAnnotations(
    sources.map(({ meta, items }) => ({
      // Noms à jour avant que la fusion retire les identifiants de ligne.
      state: reconcileAnnotationRows(readAnnotations(meta), items).state,
    })),
  );
  if (!merged.items.length && !merged.opaque.length) return undefined;
  const { state } = reconcileAnnotationRows(merged, mergedItems);
  return { [ANNOTATIONS_META_KEY]: writeAnnotations(state) };
}
