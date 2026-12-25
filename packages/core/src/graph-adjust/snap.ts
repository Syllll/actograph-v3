import {
  formatCalendarDateTime,
  getCalendarDateParts,
  getLocalTimeZone,
  parseCalendarDateAtNoonInTimeZone,
  shiftCivilDays,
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

/** Midi du jour civil de cet instant, comme une saisie en date seule. */
function noonOfDay(ms: number, timeZone: string): number {
  const day = formatCalendarDateTime(new Date(ms), timeZone, 'DD/MM/YYYY');
  return parseCalendarDateAtNoonInTimeZone(day, timeZone)?.getTime() ?? Math.round(ms);
}

/**
 * Vrai si cet instant est un midi civil, comme toute saisie en date seule. Un
 * relevé pris à une heure réelle n'y est pas, même si la chronique n'affiche
 * que les dates : l'accrocher au jour lui ferait perdre son heure.
 */
export function isDateOnlyInstant(ms: number, timeZone: string): boolean {
  return noonOfDay(ms, timeZone) === ms;
}

/**
 * Midi du jour visé ou, hors des bornes, du jour permis le plus proche. Aucun
 * jour permis : l'instant de départ, pour que rien ne soit écrit.
 */
function snapToCivilDay(ms: number, { min, max, timeZone, fromMs }: SnapAdjustTimeOptions): number {
  const zone = timeZone ?? getLocalTimeZone();
  const bounded = Math.min(max, Math.max(min, ms));
  const noon = noonOfDay(bounded, zone);
  // Dans les bornes, le jour visé l'emporte, même si le midi voisin est plus proche.
  const day = [noon, shiftCivilDays(noon, 1, zone), shiftCivilDays(noon, -1, zone)]
    .find((candidate) => candidate >= min && candidate <= max);
  return day ?? fromMs ?? bounded;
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
 * Instant retenu pendant un glisser, toujours dans `[min, max]`. En dates seules,
 * midi d'un jour civil. Sinon l'aimant le plus proche s'il est à portée et dans les
 * bornes, à défaut le plus grand pas rond qui ne dépasse pas la durée d'un pixel.
 */
export function snapAdjustTime(ms: number, options: SnapAdjustTimeOptions): number {
  const { min, max, magnets, magnetPx, msPerPixel, dateOnly } = options;
  if (dateOnly) return snapToCivilDay(ms, options);
  let nearest: number | null = null;
  for (const magnet of magnets) {
    if (magnet < min || magnet > max || Math.abs(magnet - ms) > magnetPx * msPerPixel) continue;
    if (nearest === null || Math.abs(magnet - ms) < Math.abs(nearest - ms)) nearest = magnet;
  }
  return Math.min(max, Math.max(min, nearest ?? snapToRoundStep(ms, options)));
}
