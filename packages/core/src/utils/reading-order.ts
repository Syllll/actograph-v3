import type { IReading } from '../types/reading.types';
import { ReadingTypeEnum } from '../enums/reading-type.enum';

export function getReadingTimeMs(reading: IReading): number {
  // JSON responses can still contain ISO strings before hydration.
  return reading.dateTime instanceof Date
    ? reading.dateTime.getTime()
    : new Date(reading.dateTime).getTime();
}

/** Match the API's date, COALESCE(sortOrder, id), id ordering.
 * Unpositioned local events (including the mini graph's closing STOP)
 * follow persisted events at the same instant, in insertion order.
 */
export function compareReadingsByTime(a: IReading, b: IReading): number {
  const time = getReadingTimeMs(a) - getReadingTimeMs(b);
  if (time) return time;
  const leftId = a.id ?? Number.MAX_SAFE_INTEGER;
  const rightId = b.id ?? Number.MAX_SAFE_INTEGER;
  return (a.sortOrder ?? leftId) - (b.sortOrder ?? rightId) || leftId - rightId;
}

/** Invalid dates cannot contribute to display bounds or recording state. */
export function sortReadingsByTime(readings: readonly IReading[]): IReading[] {
  return readings
    .filter((reading) => Number.isFinite(getReadingTimeMs(reading)))
    .sort(compareReadingsByTime);
}

/**
 * Règle partagée de la fin explicite : à instant égal, le relevé de fin
 * (`stateEndName`) passe avant l'état. Renvoie 0 dans tous les autres cas,
 * et toujours 0 sans observable de fin : combinée à un tri stable, elle laisse
 * alors l'ordre historique strictement inchangé. Utilisée par le graphe,
 * les statistiques et les plages (`state-ranges`).
 */
export function compareStateEndFirst(
  a: Pick<IReading, 'type' | 'name'>,
  b: Pick<IReading, 'type' | 'name'>,
  stateEndName: string | null | undefined,
): number {
  if (!stateEndName) return 0;
  return compareStateEndFlags(
    a.type === ReadingTypeEnum.DATA && a.name === stateEndName,
    b.type === ReadingTypeEnum.DATA && b.name === stateEndName,
  );
}

/** Même règle sur des drapeaux « est une fin » déjà calculés. */
export function compareStateEndFlags(aIsEnd: boolean, bIsEnd: boolean): number {
  if (aIsEnd === bIsEnd) return 0;
  return aIsEnd ? -1 : 1;
}

/**
 * Relevés d'une catégorie triés par instant, la fin avant l'état à instant
 * égal ; à égalité restante, l'ordre reçu est gardé (tri stable). Sans
 * observable de fin, seul l'instant compte, comme avant.
 */
export function sortCategoryReadingsByTime<T extends IReading>(
  readings: readonly T[],
  stateEndName: string | null | undefined,
): T[] {
  return [...readings].sort(
    (a, b) => getReadingTimeMs(a) - getReadingTimeMs(b) || compareStateEndFirst(a, b, stateEndName),
  );
}
