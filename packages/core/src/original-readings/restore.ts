import type { ReadingBatchOperation } from '../graph-adjust/types';
import type { IReading } from '../types';
import { getReadingTimeMs } from '../utils/reading-order';
import { getReadingRef } from '../utils/state-ranges';
import type { OriginalDiff, OriginalReading } from './types';

/** Clé de comparaison : une description vide vaut une description absente. */
function contentKey(type: string, name: string | null | undefined, ms: number, description: string | null | undefined): string {
  return JSON.stringify([type, name ?? null, ms, description || null]);
}

/**
 * Compare l'origine aux relevés courants par contenu (type, nom, instant,
 * description), jamais par identifiant ni par ordre. Deux relevés identiques
 * comptent deux fois. Un relevé courant à la date illisible, que la copie ne
 * peut pas contenir, est ignoré.
 */
export function diffWithOriginal(
  original: readonly OriginalReading[],
  current: readonly IReading[],
): OriginalDiff {
  const remaining = new Map<string, number>();
  for (const reading of original) {
    const key = contentKey(reading.type, reading.name, reading.ms, reading.description);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }

  let kept = 0;
  const extra: OriginalDiff['extra'] = [];
  current.forEach((reading, index) => {
    const ms = getReadingTimeMs(reading);
    if (!Number.isFinite(ms)) return;
    const key = contentKey(reading.type, reading.name, ms, reading.description);
    const count = remaining.get(key) ?? 0;
    if (count > 0) {
      remaining.set(key, count - 1);
      kept += 1;
    } else {
      extra.push({ ref: getReadingRef(reading, index), reading });
    }
  });

  const missing = original.filter((reading) => {
    const key = contentKey(reading.type, reading.name, reading.ms, reading.description);
    const count = remaining.get(key) ?? 0;
    if (count === 0) return false;
    remaining.set(key, count - 1);
    return true;
  });
  return { kept, missing, extra };
}

/**
 * Lot minimal qui ramène les relevés courants à l'origine : les relevés en trop
 * sont supprimés, les absents recréés, les identiques ne sont pas touchés.
 */
export function planRestoreOriginal(
  original: readonly OriginalReading[],
  current: readonly IReading[],
): ReadingBatchOperation[] {
  const { missing, extra } = diffWithOriginal(original, current);
  return [
    ...extra.map(({ ref }): ReadingBatchOperation => ({ type: 'delete', readingId: ref })),
    ...missing.map((reading, index): ReadingBatchOperation => ({
      type: 'create',
      key: `original:${index}`,
      reading: {
        type: reading.type,
        name: reading.name,
        dateTime: new Date(reading.ms),
        description: reading.description,
        sortOrder: reading.sortOrder,
      },
    })),
  ];
}
