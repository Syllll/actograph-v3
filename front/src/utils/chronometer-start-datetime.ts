import { ReadingTypeEnum } from '@actograph/core';
import { CHRONOMETER_T0 } from './chronometer.constants';

type StartDateReading = {
  type: string;
  dateTime: Date | string;
};

/** Dernier relevé (en ms), parmi ceux d'un type de `types` s'il est donné ; null sans relevé daté. */
const lastReadingMs = (readings: StartDateReading[], types?: readonly string[]): number | null => {
  let last: number | null = null;
  for (const reading of readings) {
    if (types && !types.includes(reading.type)) continue;
    const ms = readingDateTimeMs(reading);
    if (Number.isFinite(ms) && (last == null || ms > last)) last = ms;
  }
  return last;
};

const readingDateTimeMs = (reading: StartDateReading): number => {
  const date = reading.dateTime instanceof Date ? reading.dateTime : new Date(reading.dateTime);
  return date.getTime();
};

/** t0 + elapsed. Never wall-clock Date.now() (that displays as ~13748 days). */
export const chronometerDateTimeFromElapsed = (elapsedSeconds: number): Date => {
  const t0Ms = CHRONOMETER_T0.getTime();
  return new Date(t0Ms + Math.max(0, elapsedSeconds) * 1000);
};

/**
 * Clock position (seconds) for starting a session without a video. A chronicle
 * that already has readings continues just after the last one: restarting at
 * zero would mix the new readings with those of the previous session.
 */
export const resolveChronometerStartElapsed = (
  readings: StartDateReading[],
  elapsedSeconds: number,
): number => {
  const lastMs = lastReadingMs(readings);
  if (lastMs == null) return elapsedSeconds;
  return Math.max(elapsedSeconds, (lastMs + 1 - CHRONOMETER_T0.getTime()) / 1000);
};

/**
 * Chronometer START dateTime.
 * First session stays at t0 (displayed duration 0). Afterwards, the new START
 * must be strictly later than the previous START and STOP: a second START at
 * t0 sorts before the previous STOP, so isRecordingActiveFromReadings stays
 * false and the board still asks for START while Rec/Pause is already running.
 */
export const resolveChronometerStartDateTime = (
  readings: StartDateReading[],
  elapsedSeconds: number,
): Date => {
  const t0Ms = CHRONOMETER_T0.getTime();
  const playheadMs = t0Ms + Math.max(0, elapsedSeconds) * 1000;
  const lastSessionMs = lastReadingMs(readings, [ReadingTypeEnum.START, ReadingTypeEnum.STOP]);
  if (lastSessionMs == null) {
    return new Date(t0Ms);
  }
  return new Date(Math.max(playheadMs, lastSessionMs + 1));
};
