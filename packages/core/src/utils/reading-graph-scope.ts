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

function displayBounds(sorted: IReading[]): { startMs: number; endMs: number } | null {
  if (!sorted.length) return null;
  const firstStart = sorted.find((reading) => reading.type === ReadingTypeEnum.START);
  const stop = lastStopIndex(sorted);
  const end = stop < 0 || hasRestart(sorted, stop) ? sorted.length - 1 : stop;
  return {
    startMs: getReadingTimeMs(firstStart ?? sorted[0]),
    endMs: getReadingTimeMs(sorted[end]),
  };
}

export function getGraphDisplayTimeBounds(
  readings: IReading[]
): { startMs: number; endMs: number } | null {
  return displayBounds(sortReadingsByTime(readings));
}

/** Compute bounds and content from one sorted snapshot for both statistics and rendering. */
export function getGraphDisplayScope(readings: IReading[]) {
  const sorted = sortReadingsByTime(readings);
  const bounds = displayBounds(sorted);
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

export function filterReadingsForGraphDisplay(readings: IReading[]): IReading[] {
  if (!readings?.length) return readings ?? [];
  return getGraphDisplayScope(readings).scopedReadings;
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
