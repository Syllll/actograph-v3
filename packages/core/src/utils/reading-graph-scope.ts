import { ReadingTypeEnum } from '../enums/reading-type.enum';
import type { IReading } from '../types/reading.types';
import { getReadingTimeMs, sortReadingsByTime } from './reading-order';

function lastStopIndex(sorted: IReading[]): number {
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].type === ReadingTypeEnum.STOP) return i;
  }
  return -1;
}

export function getLastStopReading(readings: IReading[]): IReading | null {
  const sorted = sortReadingsByTime(readings);
  return sorted[lastStopIndex(sorted)] ?? null;
}

function hasRestart(sorted: IReading[], stopIndex: number): boolean {
  if (stopIndex < 0) return false;
  for (let i = stopIndex + 1; i < sorted.length; i++) {
    if (sorted[i].type === ReadingTypeEnum.START) return true;
  }
  return false;
}

/** A START may follow a STOP even when both share the same millisecond. */
export function hasSessionStartAfterLastStop(readings: IReading[]): boolean {
  const sorted = sortReadingsByTime(readings);
  return hasRestart(sorted, lastStopIndex(sorted));
}

/**
 * Bornes d'une chronique :
 * - `session` (défaut, historique) : du premier START au dernier STOP ; les
 *   relevés placés avant le START sont hors de la chronique ;
 * - `readings` : la chronique commence au premier relevé, START compris (les
 *   relevés saisis avant le START restent dans la chronique). La fin est la
 *   même qu'en `session`.
 */
export const READING_BOUNDS_MODES = ['session', 'readings'] as const;
export type ReadingBoundsMode = (typeof READING_BOUNDS_MODES)[number];
export const DEFAULT_READING_BOUNDS: ReadingBoundsMode = 'session';

export interface ReadingScopeOptions {
  readingBounds?: ReadingBoundsMode;
}

function displayBounds(
  sorted: IReading[],
  options?: ReadingScopeOptions,
): { startMs: number; endMs: number } | null {
  if (!sorted.length) return null;
  const firstStart = sorted.find((reading) => reading.type === ReadingTypeEnum.START);
  const stop = lastStopIndex(sorted);
  const end = stop < 0 || hasRestart(sorted, stop) ? sorted.length - 1 : stop;
  const start = options?.readingBounds === 'readings' ? sorted[0] : firstStart ?? sorted[0];
  return {
    startMs: getReadingTimeMs(start),
    endMs: getReadingTimeMs(sorted[end]),
  };
}

export function getGraphDisplayTimeBounds(
  readings: IReading[],
  options?: ReadingScopeOptions,
): { startMs: number; endMs: number } | null {
  return displayBounds(sortReadingsByTime(readings), options);
}

/**
 * Vrai si la chronique reste ouverte après son dernier état : aucun STOP ne
 * suit le dernier relevé DATA (pas de STOP, ou une reprise après le dernier).
 */
export function isReadingSessionOpen(readings: IReading[]): boolean {
  const sorted = sortReadingsByTime(readings);
  let lastData = -1;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].type === ReadingTypeEnum.DATA) {
      lastData = i;
      break;
    }
  }
  if (lastData < 0) return false;
  for (let i = lastData + 1; i < sorted.length; i++) {
    if (sorted[i].type === ReadingTypeEnum.STOP) return false;
  }
  return true;
}

/** Compute bounds and content from one sorted snapshot for both statistics and rendering. */
export function getGraphDisplayScope(readings: IReading[], options?: ReadingScopeOptions) {
  const sorted = sortReadingsByTime(readings);
  const bounds = displayBounds(sorted, options);
  if (!bounds) return { scopedReadings: [], bounds };

  let inOrphanZone = false;
  const scopedReadings = sorted.filter((reading) => {
    const timeMs = getReadingTimeMs(reading);
    if (timeMs < bounds.startMs || timeMs > bounds.endMs) return false;
    if (reading.type === ReadingTypeEnum.STOP) {
      inOrphanZone = true;
      return true;
    }
    if (reading.type === ReadingTypeEnum.START) inOrphanZone = false;
    return !inOrphanZone;
  });
  return { scopedReadings, bounds };
}

export function filterReadingsForGraphDisplay(
  readings: IReading[],
  options?: ReadingScopeOptions,
): IReading[] {
  if (!readings?.length) return readings ?? [];
  return getGraphDisplayScope(readings, options).scopedReadings;
}

/** Flag orphan readings between sessions as well as after the final STOP. */
export function hasReadingsAfterLastStop(readings: IReading[]): boolean {
  let stopped = false;
  for (const reading of sortReadingsByTime(readings)) {
    if (reading.type === ReadingTypeEnum.STOP) stopped = true;
    else if (reading.type === ReadingTypeEnum.START) stopped = false;
    else if (stopped) return true;
  }
  return false;
}
