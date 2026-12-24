import {
  formatCalendarDateTime,
  getCalendarDateParts,
  getLocalTimeZone,
  parseCalendarDateAtNoonInTimeZone,
  utcMsFromCivil,
} from '../utils/observation-time-zone';
import type { SnapAdjustTimeOptions } from './types';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** Pas ronds, du plus fin au plus grand. */
const ROUND_STEPS_MS = [
  1, 10, 100,
  SECOND, 5 * SECOND, 10 * SECOND, 30 * SECOND,
  MINUTE, 5 * MINUTE, 10 * MINUTE, 30 * MINUTE,
  HOUR, 6 * HOUR, 12 * HOUR, 24 * HOUR,
] as const;

/** Jour civil le plus proche : midi de ce jour, comme une saisie en date seule. */
function snapToCivilDay(ms: number, timeZone: string | undefined): number {
  const zone = timeZone ?? getLocalTimeZone();
  const day = formatCalendarDateTime(new Date(ms), zone, 'DD/MM/YYYY');
  return parseCalendarDateAtNoonInTimeZone(day, zone)?.getTime() ?? Math.round(ms);
}

function snapToRoundStep(ms: number, { msPerPixel, originMs, timeZone }: SnapAdjustTimeOptions): number {
  const step = ROUND_STEPS_MS.reduce<number>((best, candidate) => (candidate <= msPerPixel ? candidate : best), 1);
  const instant = Math.round(ms);
  // Les heures rondes se lisent sur l'axe : à partir de zéro en durées, à
  // l'heure du fuseau en dates.
  const origin = originMs ?? instant - utcMsFromCivil(getCalendarDateParts(new Date(instant), timeZone));
  return origin + Math.round((instant - origin) / step) * step;
}

/**
 * Instant retenu pendant un glisser : l'aimant le plus proche s'il est à portée,
 * sinon le jour civil (dates seules) ou le plus grand pas rond qui ne dépasse
 * pas la durée d'un pixel. Toujours dans `[min, max]` ; un aimant hors de ces
 * bornes ne compte pas.
 */
export function snapAdjustTime(ms: number, options: SnapAdjustTimeOptions): number {
  const { min, max, magnets, magnetPx, msPerPixel, dateOnly, timeZone } = options;
  let nearest: number | null = null;
  for (const magnet of magnets) {
    if (magnet < min || magnet > max || Math.abs(magnet - ms) > magnetPx * msPerPixel) continue;
    if (nearest === null || Math.abs(magnet - ms) < Math.abs(nearest - ms)) nearest = magnet;
  }
  const snapped = nearest ?? (dateOnly ? snapToCivilDay(ms, timeZone) : snapToRoundStep(ms, options));
  return Math.min(max, Math.max(min, snapped));
}
