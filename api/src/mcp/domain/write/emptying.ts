import { ReadingTypeEnum } from '@actograph/core';
import type { SnapshotLike } from '../../contracts/snapshot';

/** Ce qu'une chronique contient d'observations. */
export interface ChronicleSize {
  /** Relevés de données : Début, Fin et pauses ne sont pas des observations. */
  readings: number;
  categories: number;
}

export function sizeOf(
  chronicle: Pick<SnapshotLike, 'protocol' | 'readings'>,
): ChronicleSize {
  return {
    readings: chronicle.readings.filter(
      ({ type }) => type === ReadingTypeEnum.DATA,
    ).length,
    categories: countCategories(chronicle.protocol?.items),
  };
}

function countCategories(items: string | undefined): number {
  try {
    const parsed: unknown = JSON.parse(items ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((item) => item?.type !== 'observable').length
      : 0;
  } catch {
    return 0;
  }
}

/**
 * Vrai s'il resterait moins de la moitié des relevés, ou plus aucune catégorie.
 * Jugé sur l'effet : la façon de supprimer n'y change rien.
 */
export function wouldEmpty(
  baseline: ChronicleSize,
  after: ChronicleSize,
): boolean {
  return (
    after.readings * 2 < baseline.readings ||
    (baseline.categories > 0 && after.categories === 0)
  );
}
