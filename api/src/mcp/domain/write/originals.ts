import {
  freezeOriginalReadings,
  ORIGINAL_READINGS_META_KEY,
  resolveGraphEditingPolicy,
} from '@actograph/core';
import { toCoreReadings } from '../read/chronicle-view';
import type { LoadedChronicle } from './snapshot-codec';

/**
 * Clé de `meta` à ajouter avant de changer des relevés, ou `null`. Une
 * observation enregistrée garde la copie de ses relevés d'origine, prise avant
 * la première modification, comme lors d'un ajustement sur le graphe.
 */
export function missingOriginals(
  before: LoadedChronicle,
): Record<string, unknown> | null {
  const keeps =
    before.readings.length > 0 &&
    !before.meta?.[ORIGINAL_READINGS_META_KEY] &&
    resolveGraphEditingPolicy({
      mode: before.mode,
      meta: before.meta,
      videoPath: before.hasVideo ? 'video' : null,
    }).keepOriginal;
  return keeps
    ? {
        [ORIGINAL_READINGS_META_KEY]: freezeOriginalReadings(
          toCoreReadings(before),
          new Date(),
        ),
      }
    : null;
}
