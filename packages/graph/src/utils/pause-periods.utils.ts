import { calculatePausePeriods, calculateSessionGaps } from '@actograph/core';
import type { IPeriod, IReading } from '@actograph/core';

/**
 * Pause intervals for graph rendering (overlay tranche 2).
 * Reuses core pairing logic; pauses do not affect continuous segment geometry.
 */
export function getGraphPausePeriods(readings: IReading[]): IPeriod[] {
  return calculatePausePeriods(readings);
}

/** Temps non observé entre deux séances, d'une Fin au Début suivant : dessiné comme une pause. */
export function getGraphSessionGaps(readings: IReading[]): IPeriod[] {
  return calculateSessionGaps(readings);
}
