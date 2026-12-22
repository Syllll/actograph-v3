import { ObservationModeEnum } from '../enums/observation.enum';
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
 * Fin d'un état resté ouvert (`observation.meta.openStateEnd`) :
 * - `lastReading` (défaut, historique) : le tracé s'arrête au dernier relevé ;
 * - `axisEnd` : l'état se prolonge jusqu'à maintenant, sur le graphe comme
 *   dans les statistiques (saisie manuelle).
 * Le début ne dépend d'aucune option : le premier START fait foi partout.
 */
export const OPEN_STATE_END_MODES = ['lastReading', 'axisEnd'] as const;
export type OpenStateEndMode = (typeof OPEN_STATE_END_MODES)[number];
export const DEFAULT_OPEN_STATE_END: OpenStateEndMode = 'lastReading';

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
  readings: IReading[],
): { startMs: number; endMs: number } | null {
  return displayBounds(sortReadingsByTime(readings));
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

/** Nom du STOP synthétique d'une chronique restée ouverte ; jamais enregistré. */
export const OPEN_SESSION_END_NAME = '__open-session-end__';

/**
 * Relevés d'une chronique restée ouverte, terminés par un STOP synthétique à
 * l'instant présent (ou au dernier relevé s'il est plus tardif). C'est la
 * même fin que sur le graphe. Avec `lastReading`, en chronomètre ou si la
 * chronique est close, les relevés sont renvoyés tels quels.
 */
export function closeOpenSession(
  readings: IReading[],
  options: { openStateEnd?: OpenStateEndMode; mode?: string | null; nowMs?: number },
): IReading[] {
  if (options.openStateEnd !== 'axisEnd' || options.mode === ObservationModeEnum.Chronometer) return readings;
  // Comme le graphe : un relevé écarté (après le dernier STOP, avant le START) ne rouvre rien.
  if (!isReadingSessionOpen(getGraphDisplayScope(readings).scopedReadings)) return readings;
  const bounds = getGraphDisplayTimeBounds(readings);
  if (!bounds) return readings;
  return [...readings, {
    type: ReadingTypeEnum.STOP,
    name: OPEN_SESSION_END_NAME,
    dateTime: new Date(Math.max(bounds.endMs, options.nowMs ?? Date.now())),
  }];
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

export function filterReadingsForGraphDisplay(
  readings: IReading[],
): IReading[] {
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

/**
 * Relevés DATA placés avant le premier START, donc hors de la chronique :
 * le START concerné et l'instant du plus ancien d'entre eux, pour proposer de
 * reculer le début. `null` sans START ou si rien ne le précède.
 */
export function findReadingsBeforeStart<T extends IReading>(
  readings: readonly T[],
): { start: T; earliest: Date } | null {
  const sorted = sortReadingsByTime(readings) as T[];
  const start = sorted.find((reading) => reading.type === ReadingTypeEnum.START);
  const first = sorted.find((reading) => reading.type === ReadingTypeEnum.DATA);
  if (!start || !first || getReadingTimeMs(first) >= getReadingTimeMs(start)) return null;
  return { start, earliest: new Date(getReadingTimeMs(first)) };
}
