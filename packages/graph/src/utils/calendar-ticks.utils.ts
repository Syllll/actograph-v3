/**
 * Graduations calendaires réelles de l'axe X (mode calendrier).
 *
 * Les graduations tombent au 1er janvier, au 1er du mois, au lundi des
 * semaines ISO 8601 (semaine 1 = celle qui contient le premier jeudi) ou à
 * minuit, calculés dans le fuseau de la chronique (heure locale de l'appareil
 * sans fuseau). Quand il y aurait trop de graduations, l'unité monte à
 * l'unité supérieure alignée (jour, semaine, mois, année) plutôt qu'à un
 * multiple arbitraire de jours ou de semaines ; seuls les mois (tous les 2, 3
 * ou 6 mois, alignés sur janvier) et les années (tous les 2, 5, 10 ans…)
 * prennent un pas multiple. Sur une plage plus courte (réglette), l'unité
 * choisie redevient effective.
 *
 * Module pur : aucune dépendance à PixiJS.
 */
import { getCalendarDateParts, TimeDisplayFormatEnum } from '@actograph/core';

export type CalendarTickUnit = 'year' | 'month' | 'isoWeek' | 'day';

export interface CalendarTick {
  timeMs: number;
  label: string;
}

export interface CalendarTicksInput {
  startMs: number;
  endMs: number;
  unit: CalendarTickUnit;
  /** Fuseau IANA de la chronique ; absent = heure locale de l'appareil. */
  timeZone?: string;
  /** Nombre maximal de graduations avant de passer à un pas multiple. */
  maxTicks?: number;
}

export const DEFAULT_CALENDAR_MAX_TICKS = 10;

/** Pas multiples candidats, par unité, du plus fin au plus large. */
export const CALENDAR_TICK_STEPS: Readonly<Record<CalendarTickUnit, readonly number[]>> = {
  year: [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000],
  month: [1, 2, 3, 6, 12, 24, 60, 120],
  isoWeek: [1, 2, 4, 13, 26, 52, 104, 260, 520],
  day: [1, 2, 7, 14, 28, 91, 182, 364, 728],
};

const DAY_MS = 24 * 60 * 60 * 1000;

interface CivilDate {
  year: number;
  month: number;
  day: number;
}

// ---------------------------------------------------------------------------
// Arithmétique civile pure (calendrier grégorien proleptique)
// ---------------------------------------------------------------------------

/** Jours depuis le 1970-01-01 (algorithme « days from civil »). */
export function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Date civile d'un nombre de jours depuis le 1970-01-01. */
export function civilFromDays(days: number): CivilDate {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

/** Indice de semaine absolu : semaines commençant le lundi (lundi 1969-12-29 = 0). */
function weekIndexFromDays(days: number): number {
  return Math.floor((days + 3) / 7);
}

function mondayDaysOfWeekIndex(weekIndex: number): number {
  return weekIndex * 7 - 3;
}

/** Numéro et année de semaine ISO 8601 d'un jour. */
export function isoWeekOfDays(days: number): { isoYear: number; week: number } {
  const monday = mondayDaysOfWeekIndex(weekIndexFromDays(days));
  const thursday = civilFromDays(monday + 3);
  const firstOfYear = daysFromCivil(thursday.year, 1, 1);
  return {
    isoYear: thursday.year,
    week: Math.floor((monday + 3 - firstOfYear) / 7) + 1,
  };
}

// ---------------------------------------------------------------------------
// Conversions instant ↔ date civile dans un fuseau
// ---------------------------------------------------------------------------

function civilOfInstant(ms: number, timeZone?: string): CivilDate {
  const parts = getCalendarDateParts(new Date(ms), timeZone);
  return { year: parts.year, month: parts.month, day: parts.day };
}

function wallOffsetMs(ms: number, timeZone?: string): number {
  const p = getCalendarDateParts(new Date(ms), timeZone);
  const wallAsUtc = daysFromCivil(p.year, p.month, p.day) * DAY_MS +
    ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 + p.millisecond;
  return wallAsUtc - ms;
}

/**
 * Premier instant d'un jour civil dans le fuseau : minuit, ou le premier
 * instant existant si minuit est sauté par un changement d'heure.
 */
export function startOfCivilDayMs(year: number, month: number, day: number, timeZone?: string): number {
  const wall = daysFromCivil(year, month, day) * DAY_MS;
  const first = wall - wallOffsetMs(wall, timeZone);
  const second = wall - wallOffsetMs(first, timeZone);
  const candidates = [...new Set([first, second])].sort((a, b) => a - b);
  for (const candidate of candidates) {
    const civil = civilOfInstant(candidate, timeZone);
    if (civil.year === year && civil.month === month && civil.day === day) {
      return candidate;
    }
  }
  return Math.max(first, second);
}

// ---------------------------------------------------------------------------
// Unités : indice ↔ instant de début
// ---------------------------------------------------------------------------

function unitIndexOfCivil(unit: CalendarTickUnit, civil: CivilDate): number {
  switch (unit) {
    case 'year': return civil.year;
    case 'month': return civil.year * 12 + (civil.month - 1);
    case 'isoWeek': return weekIndexFromDays(daysFromCivil(civil.year, civil.month, civil.day));
    case 'day': return daysFromCivil(civil.year, civil.month, civil.day);
  }
}

function civilOfUnitIndex(unit: CalendarTickUnit, index: number): CivilDate {
  switch (unit) {
    case 'year': return { year: index, month: 1, day: 1 };
    case 'month': return { year: Math.floor(index / 12), month: mod(index, 12) + 1, day: 1 };
    case 'isoWeek': return civilFromDays(mondayDaysOfWeekIndex(index));
    case 'day': return civilFromDays(index);
  }
}

function unitStartMs(unit: CalendarTickUnit, index: number, timeZone?: string): number {
  const civil = civilOfUnitIndex(unit, index);
  return startOfCivilDayMs(civil.year, civil.month, civil.day, timeZone);
}

/** Alignement des pas multiples (jours : lundis pour un pas de 7). */
function alignmentOffset(unit: CalendarTickUnit): number {
  return unit === 'day' ? 3 : 0;
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

/** Libellé d'une graduation : 2014 ; 01/2014 ; S12 2014 ; 03/01/2014. */
export function formatCalendarTickLabel(
  timeMs: number,
  unit: CalendarTickUnit,
  timeZone?: string,
): string {
  if (!Number.isFinite(timeMs)) return '';
  const civil = civilOfInstant(timeMs, timeZone);
  switch (unit) {
    case 'year': return String(civil.year);
    case 'month': return `${pad(civil.month)}/${civil.year}`;
    case 'isoWeek': {
      const { isoYear, week } = isoWeekOfDays(daysFromCivil(civil.year, civil.month, civil.day));
      return `S${pad(week)} ${isoYear}`;
    }
    case 'day': return `${pad(civil.day)}/${pad(civil.month)}/${civil.year}`;
  }
}

/** Pas multiple le plus fin qui ne dépasse pas `maxTicks` graduations. */
export function chooseCalendarStep(unit: CalendarTickUnit, unitCount: number, maxTicks: number): number {
  const limit = Math.max(1, Math.floor(maxTicks));
  const steps = CALENDAR_TICK_STEPS[unit];
  for (const step of steps) {
    if (Math.ceil(unitCount / step) <= limit) return step;
  }
  let step = steps[steps.length - 1]!;
  while (Math.ceil(unitCount / step) > limit) step *= 10;
  return step;
}

/** Unité supérieure alignée, `null` pour l'année. */
const NEXT_CALENDAR_UNIT: Readonly<Record<CalendarTickUnit, CalendarTickUnit | null>> = {
  day: 'isoWeek',
  isoWeek: 'month',
  month: 'year',
  year: null,
};

/**
 * Pas multiples gardés avant de monter d'unité : aucun pour les jours et les
 * semaines (leurs multiples tomberaient sur des dates arbitraires), des
 * diviseurs de 12 pour les mois (alignés sur janvier).
 */
const ALIGNED_STEPS: Readonly<Record<CalendarTickUnit, readonly number[] | null>> = {
  day: [1],
  isoWeek: [1],
  month: [1, 2, 3, 6],
  year: null,
};

export interface CalendarTickPlan {
  /** Unité effectivement utilisée (l'unité demandée ou une unité supérieure). */
  unit: CalendarTickUnit;
  step: number;
  ticks: CalendarTick[];
}

/**
 * Graduations calendaires de `[startMs, endMs]`, bornes incluses, avec
 * l'unité effective. `null` pour une plage invalide ou sans graduation.
 */
export function computeCalendarTickPlan(input: CalendarTicksInput): CalendarTickPlan | null {
  const { startMs, endMs, timeZone } = input;
  const maxTicks = Math.max(1, Math.floor(input.maxTicks ?? DEFAULT_CALENDAR_MAX_TICKS));
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null;

  let unit: CalendarTickUnit = input.unit;
  for (;;) {
    let firstIndex = unitIndexOfCivil(unit, civilOfInstant(startMs, timeZone));
    if (unitStartMs(unit, firstIndex, timeZone) < startMs) firstIndex += 1;
    const lastIndex = unitIndexOfCivil(unit, civilOfInstant(endMs, timeZone));
    if (lastIndex < firstIndex) return null;
    const count = lastIndex - firstIndex + 1;
    const aligned = ALIGNED_STEPS[unit];
    const next = NEXT_CALENDAR_UNIT[unit];
    let step: number | undefined;
    if (aligned) {
      step = aligned.find((candidate) => Math.ceil(count / candidate) <= maxTicks);
      if (step === undefined && next) {
        unit = next;
        continue;
      }
    }
    step ??= chooseCalendarStep(unit, count, maxTicks);
    const ticks = buildTicks(unit, step, firstIndex, lastIndex, startMs, endMs, timeZone);
    return ticks.length > 0 ? { unit, step, ticks } : null;
  }
}

/**
 * Graduations calendaires de `[startMs, endMs]`, bornes incluses.
 * Renvoie une liste vide pour une plage invalide.
 */
export function computeCalendarTicks(input: CalendarTicksInput): CalendarTick[] {
  return computeCalendarTickPlan(input)?.ticks ?? [];
}

function buildTicks(
  unit: CalendarTickUnit,
  step: number,
  firstIndex: number,
  lastIndex: number,
  startMs: number,
  endMs: number,
  timeZone?: string,
): CalendarTick[] {
  const offset = alignmentOffset(unit);
  const alignedFirst = firstIndex + mod(-(firstIndex + offset), step);

  const ticks: CalendarTick[] = [];
  for (let index = alignedFirst; index <= lastIndex; index += step) {
    const timeMs = unitStartMs(unit, index, timeZone);
    if (timeMs < startMs || timeMs > endMs) continue;
    ticks.push({ timeMs, label: formatCalendarTickLabel(timeMs, unit, timeZone) });
  }
  return ticks;
}

/**
 * Durée affichée à partir de laquelle l'unité `auto` passe aux dates sans
 * heures. Sous les 7 jours ronds, pour qu'une semaine civile reste du même
 * côté du seuil malgré un changement d'heure.
 */
export const AUTO_CALENDAR_MIN_SPAN_MS = 6.5 * DAY_MS;
/** Seuil avec le format « Date seule » : en dessous, les dates se répéteraient. */
export const AUTO_CALENDAR_DATE_ONLY_MIN_SPAN_MS = 1.5 * DAY_MS;
/** Deux semaines en jours, trois mois en semaines, puis mois et années. */
export const AUTO_CALENDAR_MAX_TICKS = 14;

const AVERAGE_UNIT_MS: Readonly<Record<CalendarTickUnit, number>> = {
  day: DAY_MS,
  isoWeek: 7 * DAY_MS,
  month: 30.436875 * DAY_MS,
  year: 365.2425 * DAY_MS,
};

/** Un format fixe avec des heures est un choix explicite : il garde ses graduations. */
export function allowsAutoCalendarTicks(format: TimeDisplayFormatEnum | undefined): boolean {
  return format === undefined || format === TimeDisplayFormatEnum.Auto ||
    format === TimeDisplayFormatEnum.DateOnly;
}

/** Unité et pas d'une durée : ils ne dépendent que d'elle, pour rester stables quand la plage glisse. */
function chooseAutoCalendarScale(spanMs: number): { unit: CalendarTickUnit; step: number } {
  for (const unit of ['day', 'isoWeek', 'month'] as const) {
    const step = ALIGNED_STEPS[unit]!.find(
      (candidate) => spanMs / (AVERAGE_UNIT_MS[unit] * candidate) <= AUTO_CALENDAR_MAX_TICKS);
    if (step !== undefined) return { unit, step };
  }
  return {
    unit: 'year',
    step: chooseCalendarStep('year', spanMs / AVERAGE_UNIT_MS.year, AUTO_CALENDAR_MAX_TICKS),
  };
}

/**
 * Unité `auto` : graduations calendaires (jour, semaine, mois, année) quand la
 * durée affichée est longue. `null` sur une durée courte ou avec un format à
 * heures : calcul historique. Les semaines sont datées du lundi plutôt que
 * numérotées.
 */
export function resolveAutoCalendarTicks(input: {
  startMs: number;
  endMs: number;
  timeDisplayFormat?: TimeDisplayFormatEnum;
  timeZone?: string;
}): CalendarTickPlan | null {
  const { startMs, endMs, timeDisplayFormat, timeZone } = input;
  if (!allowsAutoCalendarTicks(timeDisplayFormat)) return null;
  const minSpan = timeDisplayFormat === TimeDisplayFormatEnum.DateOnly
    ? AUTO_CALENDAR_DATE_ONLY_MIN_SPAN_MS
    : AUTO_CALENDAR_MIN_SPAN_MS;
  const spanMs = endMs - startMs;
  if (!Number.isFinite(spanMs) || spanMs < minSpan) return null;
  const { unit, step } = chooseAutoCalendarScale(spanMs);
  const firstIndex = unitIndexOfCivil(unit, civilOfInstant(startMs, timeZone));
  const lastIndex = unitIndexOfCivil(unit, civilOfInstant(endMs, timeZone));
  const ticks = buildTicks(unit, step, firstIndex, lastIndex, startMs, endMs, timeZone);
  if (ticks.length === 0) return null;
  if (unit !== 'isoWeek') return { unit, step, ticks };
  return {
    unit,
    step,
    ticks: ticks.map(({ timeMs }) => ({ timeMs, label: formatCalendarTickLabel(timeMs, 'day', timeZone) })),
  };
}

/**
 * Origine d'axe en millisecondes : date seule `YYYY-MM-DD` (minuit dans le
 * fuseau) ou instant ISO complet. `null` si absente ou illisible.
 */
export function resolveAxisOriginMs(origin: string | null | undefined, timeZone?: string): number | null {
  if (typeof origin !== 'string' || !origin.trim()) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(origin.trim());
  if (dateOnly) {
    const ms = startOfCivilDayMs(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]), timeZone);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = new Date(origin).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Fin de l'unité calendaire qui contient `ms` : début de l'unité suivante
 * (1er janvier suivant pour l'année…). Un instant déjà au début d'une unité
 * est renvoyé tel quel.
 */
export function endOfCalendarUnitMs(ms: number, unit: CalendarTickUnit, timeZone?: string): number {
  if (!Number.isFinite(ms)) return ms;
  const index = unitIndexOfCivil(unit, civilOfInstant(ms, timeZone));
  const start = unitStartMs(unit, index, timeZone);
  return start === ms ? ms : unitStartMs(unit, index + 1, timeZone);
}

/**
 * Fin de l'axe quand un état ouvert s'y prolonge (`openStateEnd =
 * 'axisEnd'`) : la plus tardive entre le dernier relevé et maintenant quand
 * un état reste ouvert, pour qu'il soit visible, puis arrondie à la fin de
 * l'unité d'axe calendaire (fin d'année…). Sans unité, l'instant est gardé.
 * Une chronique close s'arrête à son STOP, sans arrondi.
 */
export function resolveOpenAxisEndMs(
  rawEndMs: number,
  options: { open: boolean; nowMs: number; unit: CalendarTickUnit | null; timeZone?: string },
): number {
  if (!options.open) return rawEndMs;
  const end = Number.isFinite(options.nowMs) ? Math.max(rawEndMs, options.nowMs) : rawEndMs;
  return options.unit ? endOfCalendarUnitMs(end, options.unit, options.timeZone) : end;
}
