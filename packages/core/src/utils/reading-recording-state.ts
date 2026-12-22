import type { IReading } from '../types/reading.types';
import { ReadingTypeEnum } from '../enums/reading-type.enum';
import { isEndRequired } from './observation-graph-meta';
import { getReadingTimeMs, sortReadingsByTime } from './reading-order';

function lastSessionMarker(sorted: IReading[]): ReadingTypeEnum | undefined {
  for (let i = sorted.length - 1; i >= 0; i--) {
    const { type } = sorted[i];
    if (type === ReadingTypeEnum.START || type === ReadingTypeEnum.STOP) return type;
  }
  return undefined;
}

/** Statistics remain provisional until the observation's last session has a STOP. */
export function hasMissingStopReading(readings: IReading[]): boolean {
  return (
    readings.length > 0 && lastSessionMarker(sortReadingsByTime(readings)) !== ReadingTypeEnum.STOP
  );
}

/**
 * Il manque le relevé Fin d'une chronique qui l'exige (`meta.endRequired`) :
 * pas de statistiques, et le graphe s'arrête au dernier relevé.
 */
export function isRequiredEndMissing(meta: unknown, readings: IReading[]): boolean {
  return isEndRequired(meta) && hasMissingStopReading(readings);
}

export function isRecordingActiveFromReadings(readings: IReading[]): boolean {
  return lastSessionMarker(sortReadingsByTime(readings)) === ReadingTypeEnum.START;
}

/**
 * True when recording is active and the last pause marker is an unmatched PAUSE_START.
 */
export function isRecordingPausedFromReadings(readings: IReading[]): boolean {
  const sorted = sortReadingsByTime(readings);
  if (lastSessionMarker(sorted) !== ReadingTypeEnum.START) {
    return false;
  }

  let paused = false;

  for (const reading of sorted) {
    if (
      reading.type === ReadingTypeEnum.START ||
      reading.type === ReadingTypeEnum.STOP
    ) {
      paused = false;
    } else if (reading.type === ReadingTypeEnum.PAUSE_START) {
      paused = true;
    } else if (reading.type === ReadingTypeEnum.PAUSE_END) {
      paused = false;
    }
  }

  return paused;
}

/**
 * Elapsed recording time for the active session, excluding pause intervals.
 * Returns 0 when recording is not active.
 */
export function getActiveRecordingElapsedMs(
  readings: IReading[],
  nowMs: number = Date.now(),
): number {
  const sorted = sortReadingsByTime(readings);
  if (lastSessionMarker(sorted) !== ReadingTypeEnum.START) {
    return 0;
  }

  let inSession = false;
  let runningFromMs: number | null = null;
  let elapsedMs = 0;

  for (const reading of sorted) {
    const timeMs = getReadingTimeMs(reading);

    if (reading.type === ReadingTypeEnum.START) {
      inSession = true;
      runningFromMs = timeMs;
      elapsedMs = 0;
    } else if (reading.type === ReadingTypeEnum.STOP) {
      if (runningFromMs != null) {
        elapsedMs += Math.max(0, timeMs - runningFromMs);
      }
      runningFromMs = null;
      inSession = false;
    } else if (reading.type === ReadingTypeEnum.PAUSE_START) {
      if (runningFromMs != null) {
        elapsedMs += Math.max(0, timeMs - runningFromMs);
        runningFromMs = null;
      }
    } else if (reading.type === ReadingTypeEnum.PAUSE_END) {
      if (inSession && runningFromMs == null) {
        runningFromMs = timeMs;
      }
    }
  }

  if (runningFromMs != null) {
    elapsedMs += Math.max(0, nowMs - runningFromMs);
  }

  return elapsedMs;
}
