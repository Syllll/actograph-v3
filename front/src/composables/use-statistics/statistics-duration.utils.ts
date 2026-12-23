/**
 * Formateurs des durées de la page Statistiques et de la vue Plages.
 *
 * Deux sortes de durées :
 * - une SOMME (tableaux, infobulles des diagrammes, exports) n'a pas de date de
 *   départ : `createStatisticsDurationFormatter`. Sous un an, elle s'écrit en
 *   jours (`306 j`), exacts ; à partir d'un an, en années et mois arrondis au
 *   mois le plus proche (`3 ans 10 mois`), car des jours tirés de mois moyens
 *   (`5 mois 29 j` pour janvier-juillet) affichent une précision fausse ;
 * - une PLAGE a un début et une fin : `formatCalendarSpan` donne la différence
 *   civile exacte dans le fuseau de la chronique (`3 ans 10 mois` du 01/09/2009
 *   au 01/07/2013), heure d'été et heure solaire d'avant 1911 comprises.
 *
 * Chronique de 60 jours ou moins, hors dates seules : format historique
 * (`2j 3h 4min`, `5min 6s`…). En dates seules, jamais d'heures ni de minutes.
 */
import { getCalendarDateParts, utcMsFromCivil, type CalendarDateParts } from '@actograph/core';

const DAY_MS = 24 * 60 * 60 * 1000;
export const LONG_DURATION_THRESHOLD_MS = 60 * DAY_MS;
const DAYS_PER_YEAR = 365.2425;
const DAYS_PER_MONTH = DAYS_PER_YEAR / 12;

export interface LongDurationUnits {
  year: string;
  /** À partir de deux ans. */
  years: string;
  month: string;
  day: string;
  /** Durée non nulle de moins d'un demi-jour. */
  lessThanOneDay: string;
}

/** Unités du format historique ; par défaut celles d'origine (`j`, `h`, `min`, `s`). */
export interface ShortDurationUnits {
  day: string;
  hour: string;
  minute: string;
  second: string;
}

const DEFAULT_SHORT_UNITS: ShortDurationUnits = { day: 'j', hour: 'h', minute: 'min', second: 's' };

/** Vrai quand la chronique observée dépasse 60 jours. */
export function shouldUseLongDurationFormat(observedDurationMs: number | null | undefined): boolean {
  return typeof observedDurationMs === 'number' &&
    Number.isFinite(observedDurationMs) &&
    observedDurationMs > LONG_DURATION_THRESHOLD_MS;
}

/**
 * Décompose une somme de durées : jours entiers (arrondis) sous un an, sinon
 * années et mois arrondis au mois le plus proche (`days` vaut alors 0).
 */
export function splitLongDuration(ms: number): { years: number; months: number; days: number } {
  const totalDays = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / DAY_MS));
  if (totalDays < Math.round(DAYS_PER_YEAR)) return { years: 0, months: 0, days: totalDays };
  const totalMonths = Math.round(totalDays / DAYS_PER_MONTH);
  return { years: Math.floor(totalMonths / 12), months: totalMonths % 12, days: 0 };
}

function joinParts(
  { years, months, days }: { years: number; months: number; days: number },
  ms: number,
  units: LongDurationUnits,
): string {
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ${years > 1 ? units.years : units.year}`);
  if (months > 0) parts.push(`${months} ${units.month}`);
  if (days > 0) parts.push(`${days} ${units.day}`);
  if (parts.length > 0) return parts.join(' ');
  return ms > 0 ? units.lessThanOneDay : `0 ${units.day}`;
}

/** Somme de durées : `306 j`, `3 ans 10 mois` ; `0 j` pour une durée nulle. */
export function formatLongDuration(ms: number, units: LongDurationUnits): string {
  return joinParts(splitLongDuration(ms), ms, units);
}

/** Format historique (chroniques de 60 jours ou moins, hors dates seules). */
export function formatShortDuration(ms: number, units: ShortDurationUnits = DEFAULT_SHORT_UNITS): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const { day, hour, minute, second } = units;

  if (days > 0) {
    return `${days}${day} ${hours % 24}${hour} ${minutes % 60}${minute}`;
  }
  if (hours > 0) {
    return `${hours}${hour} ${minutes % 60}${minute} ${seconds % 60}${second}`;
  }
  if (minutes > 0) {
    return `${minutes}${minute} ${seconds % 60}${second}`;
  }
  return `${seconds}${second}`;
}

/**
 * Formateur des sommes de durées, unique sur la page Statistiques. Une durée
 * courte d'une longue chronique avec heures garde ses heures et ses minutes ;
 * en dates seules, tout s'exprime en jours, mois et années.
 */
export function createStatisticsDurationFormatter(
  observedDurationMs: number | null | undefined,
  units: LongDurationUnits,
  dateOnly = false,
  shortUnits: ShortDurationUnits = DEFAULT_SHORT_UNITS,
): (ms: number) => string {
  if (dateOnly) return (ms: number) => formatLongDuration(ms, units);
  const short = (ms: number) => formatShortDuration(ms, shortUnits);
  if (!shouldUseLongDurationFormat(observedDurationMs)) return short;
  return (ms: number) => shouldUseLongDurationFormat(ms) ? formatLongDuration(ms, units) : short(ms);
}

function daysInMonth(year: number, month: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month, 0);
  return date.getUTCDate();
}

/** Heure murale en millisecondes « UTC » : les changements d'heure n'y comptent pas. */
function wallMs(parts: CalendarDateParts, dateOnly: boolean): number {
  return utcMsFromCivil(dateOnly
    ? { ...parts, hour: 0, minute: 0, second: 0, millisecond: 0 }
    : parts);
}

function addCalendarMonths(parts: CalendarDateParts, count: number): CalendarDateParts {
  const index = parts.month - 1 + count;
  const year = parts.year + Math.floor(index / 12);
  const month = ((index % 12) + 12) % 12 + 1;
  return { ...parts, year, month, day: Math.min(parts.day, daysInMonth(year, month)) };
}

/**
 * Différence civile entre deux instants, dans le fuseau de la chronique :
 * années, mois et jours du calendrier (un mois ajouté au 31 janvier mène au
 * 28 ou 29 février). En dates seules, l'heure est ignorée.
 */
export function splitCalendarSpan(
  start: Date,
  end: Date,
  timeZone: string,
  dateOnly = false,
): { years: number; months: number; days: number } {
  const from = getCalendarDateParts(start, timeZone);
  const to = getCalendarDateParts(end, timeZone);
  const fromMs = wallMs(from, dateOnly);
  const toMs = wallMs(to, dateOnly);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) {
    return { years: 0, months: 0, days: 0 };
  }
  let totalMonths = (to.year - from.year) * 12 + (to.month - from.month);
  while (totalMonths > 0 && wallMs(addCalendarMonths(from, totalMonths), dateOnly) > toMs) {
    totalMonths -= 1;
  }
  const anchorMs = wallMs(addCalendarMonths(from, totalMonths), dateOnly);
  return {
    years: Math.floor(totalMonths / 12),
    months: totalMonths % 12,
    days: Math.floor((toMs - anchorMs) / DAY_MS),
  };
}

/** Durée d'une plage (début et fin connus) : `3 ans 10 mois`, `1 mois`, `12 j`. */
export function formatCalendarSpan(
  start: Date,
  end: Date,
  timeZone: string,
  units: LongDurationUnits,
  dateOnly = false,
): string {
  return joinParts(splitCalendarSpan(start, end, timeZone, dateOnly), end.getTime() - start.getTime(), units);
}

/**
 * Formateur des plages de la vue Plages. Une plage en calendrier s'écrit en
 * différence civile quand le format long s'applique (dates seules, ou plage et
 * chronique de plus de 60 jours) ; sinon, comme les sommes. Au chronomètre,
 * les instants n'ont pas de date civile : `calendar = false`.
 */
export function createRangeDurationFormatter(options: {
  observedDurationMs: number | null | undefined;
  units: LongDurationUnits;
  shortUnits?: ShortDurationUnits;
  dateOnly: boolean;
  calendar: boolean;
  timeZone: string;
}): (ms: number, range?: { start: Date; end: Date }) => string {
  const sum = createStatisticsDurationFormatter(
    options.observedDurationMs,
    options.units,
    options.dateOnly,
    options.shortUnits,
  );
  return (ms, range) => {
    const civil = options.calendar && range && (
      options.dateOnly ||
      (shouldUseLongDurationFormat(options.observedDurationMs) && shouldUseLongDurationFormat(ms)));
    return civil
      ? formatCalendarSpan(range.start, range.end, options.timeZone, options.units, options.dateOnly)
      : sum(ms);
  };
}
