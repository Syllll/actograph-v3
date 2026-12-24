/**
 * Séances d'une chronique : une séance va d'un Début à sa Fin. Une chronique
 * peut en contenir plusieurs (reprise après une Fin, chroniques fusionnées) ; le
 * temps entre une Fin et le Début suivant n'est pas observé.
 */
import { ReadingTypeEnum } from '../enums/reading-type.enum';
import type { IPeriod } from '../types';
import type { IReading } from '../types/reading.types';
import { getReadingTimeMs, sortReadingsByTime } from './reading-order';

/**
 * Découpe des relevés déjà triés en séances. Un Début ouvre une nouvelle séance
 * seulement s'il suit une Fin de la séance en cours : deux Débuts de suite, ou
 * deux Fins de suite, sont des doublons d'une même séance.
 *
 * Les relevés placés après une Fin restent avec la séance qu'elle termine, sauf
 * ceux de l'instant exact du Début suivant, qui appartiennent à la nouvelle séance.
 */
export function splitReadingsBySession<T extends IReading>(sorted: readonly T[]): T[][] {
  const sessions: T[][] = [];
  let current: T[] = [];
  let started = false;
  let stopMs: number | null = null;
  for (const reading of sorted) {
    if (reading.type === ReadingTypeEnum.START) {
      if (started && stopMs !== null) {
        const startMs = getReadingTimeMs(reading);
        let cut = current.length;
        while (cut > 0 && stopMs < startMs && getReadingTimeMs(current[cut - 1]) === startMs) cut -= 1;
        sessions.push(current.slice(0, cut));
        current = current.slice(cut);
        stopMs = null;
      }
      started = true;
    } else if (reading.type === ReadingTypeEnum.STOP && started) {
      stopMs = getReadingTimeMs(reading);
    }
    current.push(reading);
  }
  if (current.length) sessions.push(current);
  return sessions;
}

/** Intervalles non observés entre deux séances : d'une Fin au Début suivant. */
export function calculateSessionGaps(readings: readonly IReading[]): IPeriod[] {
  const gaps: IPeriod[] = [];
  let started = false;
  let stopMs: number | null = null;
  for (const reading of sortReadingsByTime(readings)) {
    if (reading.type === ReadingTypeEnum.STOP && started) {
      // Comme sur le graphe, la première Fin arrête la séance.
      stopMs ??= getReadingTimeMs(reading);
    } else if (reading.type === ReadingTypeEnum.START) {
      const startMs = getReadingTimeMs(reading);
      if (stopMs !== null && startMs > stopMs) {
        gaps.push({ start: new Date(stopMs), end: new Date(startMs) });
      }
      started = true;
      stopMs = null;
    }
  }
  return gaps;
}

/** Vrai si du temps sépare au moins deux séances. */
export function hasSessionGaps(readings: readonly IReading[]): boolean {
  return calculateSessionGaps(readings).length > 0;
}
