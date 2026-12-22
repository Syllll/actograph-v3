import {
  closeOpenSession,
  hasMissingStopReading,
  normalizeOpenStateEnd,
  ObservationModeEnum,
  type IReading as ICoreReading,
} from '@actograph/core';

/** Partie de `useObservation()` lue ici. */
interface ObservationState {
  sharedState: { currentObservation: { mode?: string | null; meta?: unknown } | null };
  readings: { sharedState: { currentReadings: unknown[] } };
}

/**
 * Relevés pris en compte : une chronique manuelle sans relevé Fin va jusqu'à
 * maintenant, comme sur le graphe (`meta.openStateEnd`) et comme côté API.
 */
export function getStatisticsReadings(observation: ObservationState): ICoreReading[] {
  const current = observation.sharedState.currentObservation;
  return closeOpenSession((observation.readings.sharedState.currentReadings || []) as ICoreReading[], {
    openStateEnd: normalizeOpenStateEnd(current?.meta),
    mode: current?.mode,
  });
}

/** Clé du message affiché tant que la chronique n'a pas de relevé Fin ; `null` sinon. */
export function missingStopMessageKey(observation: ObservationState): string | null {
  if (!hasMissingStopReading(observation.readings.sharedState.currentReadings as ICoreReading[])) return null;
  // Le message suit le calcul : « jusqu'à aujourd'hui » seulement si la fin a été prolongée.
  return getStatisticsReadings(observation).length > observation.readings.sharedState.currentReadings.length
    ? 'statisticsUi.openUntilNowNotice'
    : 'statisticsUi.missingStopWarning';
}
