/**
 * Ordre des relevés d'un même instant. Il est donné par `sortOrder ?? id`
 * (`compareReadingsByTime`) : un relevé recréé change d'identifiant, il faut donc
 * écrire son rang pour qu'il retrouve sa place.
 */
import { ReadingTypeEnum } from '../enums';

/** Un relevé d'un instant, à sa place dans l'ordre voulu. */
export interface OrderedReading {
  key: string;
  type: string;
  /** Ordre enregistré ; `null` : à écrire (relevé créé, ou qui arrive à cet instant). */
  current: { sortOrder: number | null; id: number | null } | null;
}

/** Début passe en tête et Fin en queue à l'affichage, quel que soit leur rang. */
const isBoundary = (type: string): boolean => type === ReadingTypeEnum.START || type === ReadingTypeEnum.STOP;

/**
 * `sortOrder` à écrire, par clé, pour que les relevés d'un instant se suivent dans
 * l'ordre donné. Un relevé dont le rang convient garde le sien.
 */
export function assignSortOrders(readings: readonly OrderedReading[]): Map<string, number> {
  const currentRank = ({ current }: OrderedReading): number | null => current && (current.sortOrder ?? current.id);
  const firstKept = readings.findIndex((reading) => currentRank(reading) !== null);
  const firstRank = firstKept < 0 ? 0 : currentRank(readings[firstKept]) ?? 0;
  let last = Math.max(0, firstRank - Math.max(0, firstKept)) - 1;
  const ranked = readings.map((reading) => {
    const rank = currentRank(reading);
    const written = rank === null || rank <= last;
    last = written ? last + 1 : rank;
    return { ...reading, rank: last, written };
  });
  const lastWritten = ranked.map(({ written }) => written).lastIndexOf(true);
  // L'interface place un rang écrit avant tout relevé sans rang, et avant une Fin :
  // un relevé qui doit le précéder écrit donc aussi le sien dans ces deux cas.
  const firstStop = readings.findIndex(({ type }) => type === ReadingTypeEnum.STOP);
  const mustWrite = ({ type, current }: OrderedReading, index: number): boolean => index < lastWritten &&
    !isBoundary(type) && (current?.sortOrder == null || (firstStop >= 0 && firstStop < index));
  return new Map(ranked
    .filter((reading, index) => reading.written || mustWrite(reading, index))
    .map(({ key, rank }) => [key, rank]));
}

/**
 * Ordre final des relevés de `present` : ceux de `wanted` dans cet ordre, les
 * autres juste après celui qu'ils suivent dans `present`.
 */
export function mergeOrders(wanted: readonly string[], present: readonly string[]): string[] {
  const merged = [...new Set(wanted)].filter((key) => present.includes(key));
  present.forEach((key, index) => {
    if (merged.includes(key)) return;
    // Les précédents sont tous déjà placés.
    merged.splice(index === 0 ? 0 : merged.indexOf(present[index - 1]) + 1, 0, key);
  });
  return merged;
}
