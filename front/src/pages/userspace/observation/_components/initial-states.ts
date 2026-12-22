import { ReadingTypeEnum } from '@actograph/core';

interface DatedReading { type: string; name?: string | null; dateTime: Date | string }

/**
 * Une catégorie continue reçoit son état initial au relevé Début, une seule
 * fois. Dès qu'elle a un relevé à cet instant ou après, une reprise ne doit
 * rien ajouter : l'état courant serait daté du Début et effacerait l'initial.
 */
export function needsInitialState(
  readings: readonly DatedReading[],
  observables: readonly { name?: string | null }[],
  startMs: number,
): boolean {
  const names = new Set(observables.map((observable) => observable.name));
  return !readings.some((reading) => reading.type === ReadingTypeEnum.DATA
    && names.has(reading.name) && new Date(reading.dateTime).getTime() >= startMs);
}
