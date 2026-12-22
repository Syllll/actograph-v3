/**
 * Formateur unique des durées de la page Statistiques : tableaux, infobulles des
 * diagrammes et exports passent tous par `createStatisticsDurationFormatter`.
 *
 * - Chronique de 60 jours ou moins : format historique (`2j 3h 4min`, `5min 6s`…),
 *   strictement inchangé.
 * - Chronique de plus de 60 jours : années, mois et jours (`3 ans 4 mois 12 j`)
 *   pour les durées de plus de 60 jours ; les plus courtes gardent le format
 *   historique, sauf dans une chronique en dates seules, où l'heure n'a pas de sens.
 *   Une durée statistique est une somme, sans date de départ : l'année vaut
 *   365,2425 jours et le mois un douzième d'année (moyennes grégoriennes).
 */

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

/** Vrai quand la chronique observée dépasse 60 jours. */
export function shouldUseLongDurationFormat(observedDurationMs: number | null | undefined): boolean {
  return typeof observedDurationMs === 'number' &&
    Number.isFinite(observedDurationMs) &&
    observedDurationMs > LONG_DURATION_THRESHOLD_MS;
}

/**
 * Décompose une durée en années, mois et jours entiers (jour arrondi au plus
 * proche). Une année compte dès que sa longueur arrondie en jours est atteinte
 * (730 j = 2 a), de même pour les mois.
 */
export function splitLongDuration(ms: number): { years: number; months: number; days: number } {
  const totalDays = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / DAY_MS));
  let years = Math.floor(totalDays / DAYS_PER_YEAR);
  while (Math.round((years + 1) * DAYS_PER_YEAR) <= totalDays) years += 1;
  const afterYears = totalDays - Math.round(years * DAYS_PER_YEAR);
  let months = Math.floor(afterYears / DAYS_PER_MONTH);
  while (months < 11 && Math.round((months + 1) * DAYS_PER_MONTH) <= afterYears) months += 1;
  months = Math.min(11, months);
  const days = Math.max(0, afterYears - Math.round(months * DAYS_PER_MONTH));
  return { years, months, days };
}

/** `3 ans 4 mois 12 j` ; les parties nulles sont omises ; `0 j` pour une durée nulle. */
export function formatLongDuration(ms: number, units: LongDurationUnits): string {
  const { years, months, days } = splitLongDuration(ms);
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ${years > 1 ? units.years : units.year}`);
  if (months > 0) parts.push(`${months} ${units.month}`);
  if (days > 0) parts.push(`${days} ${units.day}`);
  if (parts.length > 0) return parts.join(' ');
  return ms > 0 ? units.lessThanOneDay : `0 ${units.day}`;
}

/** Format historique, inchangé (chroniques de 60 jours ou moins). */
export function formatShortDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) {
    return `${days}j ${hours % 24}h ${minutes % 60}min`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes % 60}min ${seconds % 60}s`;
  }
  if (minutes > 0) {
    return `${minutes}min ${seconds % 60}s`;
  }
  return `${seconds}s`;
}

/**
 * Formateur à utiliser partout sur la page. Une durée courte d'une longue
 * chronique garde ses heures et ses minutes : l'arrondir au jour la perdrait.
 */
export function createStatisticsDurationFormatter(
  observedDurationMs: number | null | undefined,
  units: LongDurationUnits,
  dateOnly = false,
): (ms: number) => string {
  if (!shouldUseLongDurationFormat(observedDurationMs)) return formatShortDuration;
  return (ms: number) => dateOnly || shouldUseLongDurationFormat(ms)
    ? formatLongDuration(ms, units)
    : formatShortDuration(ms);
}
