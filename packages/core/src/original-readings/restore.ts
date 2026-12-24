import { ProtocolItemActionEnum, ProtocolItemTypeEnum, ReadingTypeEnum } from '../enums';
import { buildSpans } from '../graph-adjust/spans';
import type { ReadingBatchOperation } from '../graph-adjust/types';
import type { IProtocolItem, IReading } from '../types';
import { normalizeReadingName } from '../utils/reading-name';
import { getReadingTimeMs, sortReadingsByTime } from '../utils/reading-order';
import { assignSortOrders, type OrderedReading } from '../utils/simultaneous-order';
import { getReadingRef, readingsToRanges } from '../utils/state-ranges';
import type { OriginalDiff, OriginalReading } from './types';

/** Clé de comparaison : un nom ou une description vide vaut une absence. */
function contentKey(type: string, name: string | null | undefined, ms: number, description: string | null | undefined): string {
  return JSON.stringify([type, normalizeReadingName(name), ms, description || null]);
}

interface Match {
  /** Pour chaque relevé d'origine, le relevé courant identique, `null` s'il est absent. */
  matched: Array<{ ref: string; reading: IReading } | null>;
  extra: OriginalDiff['extra'];
}

/** Associe l'origine aux relevés courants par contenu ; entre relevés identiques, dans l'ordre. */
function matchContents(original: readonly OriginalReading[], current: readonly IReading[]): Match {
  const refs = new Map(current.map((reading, index) => [reading, getReadingRef(reading, index)]));
  const available = new Map<string, Array<{ ref: string; reading: IReading }>>();
  for (const reading of sortReadingsByTime(current)) {
    const key = contentKey(reading.type, reading.name, getReadingTimeMs(reading), reading.description);
    available.set(key, [...(available.get(key) ?? []), { ref: refs.get(reading) as string, reading }]);
  }
  const matched = original.map((reading) =>
    available.get(contentKey(reading.type, reading.name, reading.ms, reading.description))?.shift() ?? null);
  return { matched, extra: [...available.values()].flat() };
}

/** Sans protocole, tout changement d'ordre entre deux noms compte. */
function singleCategoryProtocol(original: readonly OriginalReading[]): IProtocolItem[] {
  const names = [...new Set(original.flatMap(({ type, name }) => (type === ReadingTypeEnum.DATA && name ? [name] : [])))];
  return [{
    id: 'all',
    name: '',
    type: ProtocolItemTypeEnum.Category,
    action: ProtocolItemActionEnum.Continuous,
    children: names.map((name) => ({ id: name, name, type: ProtocolItemTypeEnum.Observable })),
  }];
}

/** Ce que l'ordre des relevés change au tracé : les plages et les séances. */
function shapeOf(readings: readonly IReading[], protocol: readonly IProtocolItem[]): string {
  return JSON.stringify([
    buildSpans(readings),
    readingsToRanges(readings, protocol).categories.map(({ ranges }) =>
      ranges.map(({ observableName, start, end, endKind }) => [observableName, start, end, endKind])),
  ]);
}

/**
 * Compare l'origine aux relevés courants par contenu (type, nom, instant,
 * description), jamais par identifiant. Deux relevés identiques comptent deux
 * fois. Un relevé courant à la date illisible, que la copie ne peut pas contenir,
 * est ignoré. L'ordre au même instant ne compte (`reordered`) que s'il change les
 * plages d'une catégorie de `protocol` ou les séances.
 */
export function diffWithOriginal(
  original: readonly OriginalReading[],
  current: readonly IReading[],
  protocol: readonly IProtocolItem[] = singleCategoryProtocol(original),
): OriginalDiff {
  const { matched, extra } = matchContents(original, current);
  const missing = original.filter((_reading, index) => !matched[index]);
  const kept = matched.flatMap((match, index) => (match ? [{ ...match.reading, sortOrder: index }] : []));
  const reordered = missing.length === 0 && extra.length === 0 && shapeOf(kept, protocol) !== shapeOf(current, protocol);
  return { kept: kept.length, missing, extra, reordered };
}

/**
 * Lot minimal qui ramène les relevés courants à l'origine : les relevés en trop
 * sont supprimés, les absents recréés, les identiques ne sont pas touchés, sauf
 * leur `sortOrder` quand l'ordre d'origine au même instant le demande.
 */
export function planRestoreOriginal(
  original: readonly OriginalReading[],
  current: readonly IReading[],
): ReadingBatchOperation[] {
  const { matched, extra } = matchContents(original, current);
  const byMs = new Map<number, OrderedReading[]>();
  original.forEach(({ type, ms }, index) => {
    const reading = matched[index]?.reading;
    const ordered: OrderedReading = {
      key: String(index),
      type,
      current: reading ? { sortOrder: reading.sortOrder ?? null, id: reading.id ?? null } : null,
    };
    byMs.set(ms, [...(byMs.get(ms) ?? []), ordered]);
  });
  const sortOrders = new Map([...byMs.values()]
    .filter((readings) => readings.length > 1)
    .flatMap((readings) => [...assignSortOrders(readings)]));

  const updates: ReadingBatchOperation[] = [];
  const creates: ReadingBatchOperation[] = [];
  original.forEach((reading, index) => {
    const match = matched[index];
    const sortOrder = sortOrders.get(String(index));
    if (match) {
      if (sortOrder !== undefined) updates.push({ type: 'update', readingId: match.ref, patch: { sortOrder } });
      return;
    }
    creates.push({
      type: 'create',
      key: `original:${index}`,
      reading: {
        type: reading.type,
        name: reading.name,
        dateTime: new Date(reading.ms),
        description: reading.description,
        sortOrder: sortOrder ?? reading.sortOrder,
      },
    });
  });
  return [...extra.map(({ ref }): ReadingBatchOperation => ({ type: 'delete', readingId: ref })), ...updates, ...creates];
}
