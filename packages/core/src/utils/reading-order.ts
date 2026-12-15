import type { IReading } from '../types/reading.types';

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
