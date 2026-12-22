/**
 * Échelle adaptative de l'axe du temps.
 *
 * Une seule échelle de pas « ronds », de la milliseconde aux millénaires. Le
 * pas retenu est le plus fin dont les libellés tiennent côte à côte : il ne
 * dépend que de la durée visible et de la longueur de l'axe en pixels, jamais
 * du début de la plage. Une fenêtre qui glisse garde donc son pas, et le même
 * axe est retrouvé à l'export ou après un aller-retour de zoom.
 *
 * Mode calendrier : graduations alignées sur l'horloge locale du fuseau de la
 * chronique (minute ronde, minuit, 1er du mois, 1er janvier, années multiples
 * du pas), en calendrier grégorien proleptique. Sous le jour, le libellé est
 * l'heure seule ; la graduation de minuit porte le jour (`13/03`) et la date
 * complète est donnée une fois, en mention de fin d'axe.
 *
 * Mode chronomètre : durées écoulées depuis `t0Ms`, sans fuseau ni calendrier.
 *
 * Module pur : aucune dépendance à PixiJS.
 */
import { civilFromDays, daysFromCivil, startOfCivilDayMs, wallOffsetMs } from './calendar-ticks.utils';
import { rotatedLabelBounds } from './axis-label-layout.utils';

export type TimeAxisMode = 'calendar' | 'chronometer';
export type TimeAxisStepUnit = 'millisecond' | 'second' | 'minute' | 'hour' | 'day' | 'month' | 'year';

export interface TimeAxisStep {
  unit: TimeAxisStepUnit;
  count: number;
  /** Durée moyenne du pas, pour comparer les pas entre eux. */
  approxMs: number;
}

export interface TimeAxisTick {
  timeMs: number;
  label: string;
  /** Largeur du libellé à plat, en px écran. */
  labelWidth: number;
  /**
   * Rang d'éclaircissage : quand les libellés ne tiennent plus (vue réduite),
   * les rangs élevés sont gardés d'abord (minuit, janvier, années rondes).
   */
  priority: number;
}

export interface TimeAxisPlan {
  step: TimeAxisStep;
  ticks: TimeAxisTick[];
  /** Date de la fin de plage quand les libellés ne portent que l'heure. */
  contextLabel: string | null;
}

export interface TimeAxisPlanInput {
  mode: TimeAxisMode;
  startMs: number;
  endMs: number;
  /** Longueur de l'axe à l'écran, hors zoom caméra, en px. */
  axisLengthPx: number;
  /** Fuseau IANA de la chronique ; absent = heure locale de l'appareil. */
  timeZone?: string;
  /** Origine des durées (mode chronomètre). */
  t0Ms?: number;
  /** Inclinaison des libellés ; `auto` se planifie à plat (0). */
  labelAngleDeg: number;
  fontSize: number;
  measureText: (text: string) => number;
  /** Pas minimal : résolution d'un format fixe (« Date seule » = 1 jour). */
  minStepMs?: number;
  /** Libellé imposé par un format fixe ; les positions restent celles de l'échelle. */
  fixedLabel?: (timeMs: number) => string;
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30.436875 * DAY_MS;
const YEAR_MS = 365.2425 * DAY_MS;

/** Écart minimal entre deux graduations libellées, en px. */
export const TIME_AXIS_MIN_TICK_GAP_PX = 48;
/** Même marge que l'anti-collision des libellés (`selectNonOverlappingLabels`). */
const LABEL_PADDING_PX = 4;
/** Aération au-delà de la stricte non-collision. */
const LABEL_SPACING_FACTOR = 1.15;
/** Garde-fou : un plan ne dépasse jamais ce nombre de graduations. */
export const TIME_AXIS_MAX_TICKS = 400;

const UNIT_MS: Readonly<Record<TimeAxisStepUnit, number>> = {
  millisecond: 1,
  second: SECOND_MS,
  minute: MINUTE_MS,
  hour: HOUR_MS,
  day: DAY_MS,
  month: MONTH_MS,
  year: YEAR_MS,
};

const SUB_DAY_COUNTS: ReadonlyArray<readonly [TimeAxisStepUnit, readonly number[]]> = [
  ['millisecond', [1, 2, 5, 10, 20, 50, 100, 200, 500]],
  ['second', [1, 2, 5, 10, 15, 30]],
  ['minute', [1, 2, 5, 10, 15, 30]],
  ['hour', [1, 2, 3, 6, 12]],
];
/** Jours du mois : tous, 1-3-5…, 1-6-11…, 1-11-21, 1-16. Toujours calés sur le 1er. */
const CALENDAR_DAY_COUNTS = [1, 2, 5, 10, 15] as const;
/** Mois calés sur janvier. */
const CALENDAR_MONTH_COUNTS = [1, 2, 3, 6] as const;

function makeStep(unit: TimeAxisStepUnit, count: number): TimeAxisStep {
  return { unit, count, approxMs: UNIT_MS[unit] * count };
}

/** Pas 1, 2, 5 × 10^k d'une unité, jusqu'à dépasser `maxMs`. */
function decadeSteps(unit: TimeAxisStepUnit, maxMs: number): TimeAxisStep[] {
  const steps: TimeAxisStep[] = [];
  for (let power = 1; steps.length < 80; power *= 10) {
    for (const base of [1, 2, 5]) {
      const step = makeStep(unit, base * power);
      steps.push(step);
      if (step.approxMs > maxMs) return steps;
    }
  }
  return steps;
}

/** Échelle complète d'un mode, du pas le plus fin au plus large. */
export function timeAxisLadder(mode: TimeAxisMode, spanMs: number): TimeAxisStep[] {
  const steps: TimeAxisStep[] = [];
  for (const [unit, counts] of SUB_DAY_COUNTS) {
    for (const count of counts) steps.push(makeStep(unit, count));
  }
  if (mode === 'chronometer') return [...steps, ...decadeSteps('day', spanMs)];
  for (const count of CALENDAR_DAY_COUNTS) steps.push(makeStep('day', count));
  for (const count of CALENDAR_MONTH_COUNTS) steps.push(makeStep('month', count));
  return [...steps, ...decadeSteps('year', spanMs)];
}

function isSubDay(step: TimeAxisStep): boolean {
  return step.unit === 'millisecond' || step.unit === 'second' || step.unit === 'minute' || step.unit === 'hour';
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

/** Année dans une date : toujours 4 chiffres (`0050`), signe pour avant l'an 0. */
export function formatDateYear(year: number): string {
  return year < 0 ? `-${pad(-year, 4)}` : pad(year, 4);
}

function floorDiv(value: number, divisor: number): number {
  return Math.floor(value / divisor);
}

/** Nombre de divisions exactes par 2 d'un entier (0 → rang maximal). */
function trailingZeros(value: number): number {
  let n = Math.abs(Math.round(value));
  if (n === 0) return 20;
  let zeros = 0;
  while (zeros < 20 && n % 2 === 0) {
    n /= 2;
    zeros += 1;
  }
  return zeros;
}

function daysInMonth(year: number, month: number): number {
  const next = month === 12 ? daysFromCivil(year + 1, 1, 1) : daysFromCivil(year, month + 1, 1);
  return next - daysFromCivil(year, month, 1);
}

// ---------------------------------------------------------------------------
// Horloge d'un fuseau : débuts de jour mémoïsés (Intl est le seul coût réel)
// ---------------------------------------------------------------------------

const DAY_START_CACHE_LIMIT = 4096;
const dayStartCaches = new Map<string, Map<number, number>>();

/** Premier instant d'un jour civil (numéro de jour depuis 1970) dans le fuseau. */
function dayStartMs(dayNumber: number, timeZone?: string): number {
  const zoneKey = timeZone ?? '';
  let cache = dayStartCaches.get(zoneKey);
  if (!cache) {
    cache = new Map();
    dayStartCaches.set(zoneKey, cache);
  }
  const cached = cache.get(dayNumber);
  if (cached !== undefined) return cached;
  const civil = civilFromDays(dayNumber);
  const ms = startOfCivilDayMs(civil.year, civil.month, civil.day, timeZone);
  if (cache.size >= DAY_START_CACHE_LIMIT) cache.clear();
  cache.set(dayNumber, ms);
  return ms;
}

/** Vide les caches du module (tests). */
export function clearTimeAxisCaches(): void {
  dayStartCaches.clear();
}

/** Heure murale d'un instant, comptée comme des millisecondes UTC. */
function wallMsOf(ms: number, timeZone?: string): number {
  return ms + wallOffsetMs(ms, timeZone);
}

interface RawTick {
  timeMs: number;
  /** Heure murale (calendrier) ou durée écoulée (chronomètre). */
  wallMs: number;
  priority: number;
}

// ---------------------------------------------------------------------------
// Génération des graduations
// ---------------------------------------------------------------------------

/** Premier instant de `]lowMs, highMs]` dont le décalage diffère de `offset`. */
function findOffsetChange(lowMs: number, highMs: number, offset: number, timeZone?: string): number {
  let low = lowMs;
  let high = highMs;
  while (high - low > 1) {
    const middle = low + Math.floor((high - low) / 2);
    if (wallOffsetMs(middle, timeZone) === offset) low = middle;
    else high = middle;
  }
  return high;
}

/**
 * Graduations sous le jour, alignées sur l'heure murale. À un changement
 * d'heure, la plage est coupée en deux : l'heure sautée n'a pas de graduation,
 * l'heure répétée en a deux de même libellé.
 */
function subDayTicks(startMs: number, endMs: number, stepMs: number, timeZone?: string): RawTick[] {
  const ticks: RawTick[] = [];
  let segmentStart = startMs;
  for (let guard = 0; guard < 8 && segmentStart <= endMs; guard++) {
    const offset = wallOffsetMs(segmentStart, timeZone);
    if (!Number.isFinite(offset)) return ticks;
    const sameOffsetAtEnd = wallOffsetMs(endMs, timeZone) === offset;
    const segmentEnd = sameOffsetAtEnd ? endMs : findOffsetChange(segmentStart, endMs, offset, timeZone) - 1;
    for (let wall = Math.ceil((segmentStart + offset) / stepMs) * stepMs;
      wall - offset <= segmentEnd && ticks.length < TIME_AXIS_MAX_TICKS; wall += stepMs) {
      const sinceMidnight = wall - floorDiv(wall, DAY_MS) * DAY_MS;
      ticks.push({
        timeMs: wall - offset,
        wallMs: wall,
        priority: sinceMidnight === 0 ? 1000 : trailingZeros(sinceMidnight / stepMs),
      });
    }
    if (sameOffsetAtEnd) break;
    segmentStart = segmentEnd + 1;
  }
  return ticks;
}

function pushDayTick(ticks: RawTick[], dayNumber: number, priority: number, input: TimeAxisPlanInput): void {
  if (ticks.length >= TIME_AXIS_MAX_TICKS) return;
  const timeMs = dayStartMs(dayNumber, input.timeZone);
  if (timeMs < input.startMs || timeMs > input.endMs) return;
  ticks.push({ timeMs, wallMs: dayNumber * DAY_MS, priority });
}

/** Graduations calendaires au jour, au mois ou à l'année. */
function calendarTicks(step: TimeAxisStep, input: TimeAxisPlanInput): RawTick[] {
  const ticks: RawTick[] = [];
  const firstDay = floorDiv(wallMsOf(input.startMs, input.timeZone), DAY_MS);
  const lastDay = floorDiv(wallMsOf(input.endMs, input.timeZone), DAY_MS);
  if (!Number.isFinite(firstDay) || !Number.isFinite(lastDay)) return ticks;
  const first = civilFromDays(firstDay);
  const last = civilFromDays(lastDay);
  const { count } = step;

  if (step.unit === 'year') {
    for (let year = floorDiv(first.year, count) * count; year <= last.year; year += count) {
      pushDayTick(ticks, daysFromCivil(year, 1, 1), trailingZeros(year / count), input);
    }
    return ticks;
  }

  const firstMonth = first.year * 12 + (first.month - 1);
  const lastMonth = last.year * 12 + (last.month - 1);
  if (step.unit === 'month') {
    for (let index = floorDiv(firstMonth, count) * count; index <= lastMonth; index += count) {
      const year = floorDiv(index, 12);
      const month = index - year * 12 + 1;
      const january = month === 1 ? 100 : 0;
      pushDayTick(ticks, daysFromCivil(year, month, 1), january + trailingZeros(index / count), input);
    }
    return ticks;
  }

  // Jours : calés sur le 1er de chaque mois. Un jour trop proche du 1er
  // suivant est omis, pour que l'écart ne descende jamais sous le pas.
  for (let index = firstMonth; index <= lastMonth && ticks.length < TIME_AXIS_MAX_TICKS; index++) {
    const year = floorDiv(index, 12);
    const month = index - year * 12 + 1;
    const length = daysInMonth(year, month);
    const monthStart = daysFromCivil(year, month, 1);
    for (let day = 1; day <= length; day += count) {
      if (day > 1 && count > 1 && day + count - 1 > length) break;
      const priority = day === 1 ? (month === 1 ? 200 : 100) : trailingZeros((day - 1) / count);
      pushDayTick(ticks, monthStart + day - 1, priority, input);
    }
  }
  return ticks;
}

/** Graduations du chronomètre : `t0 + k × pas`. */
function elapsedTicks(step: TimeAxisStep, input: TimeAxisPlanInput): RawTick[] {
  const t0 = input.t0Ms ?? 0;
  const stepMs = step.approxMs;
  const ticks: RawTick[] = [];
  for (let k = Math.ceil((input.startMs - t0) / stepMs);
    t0 + k * stepMs <= input.endMs && ticks.length < TIME_AXIS_MAX_TICKS; k++) {
    ticks.push({ timeMs: t0 + k * stepMs, wallMs: k * stepMs, priority: k === 0 ? 1000 : trailingZeros(k) });
  }
  return ticks;
}

function rawTicks(step: TimeAxisStep, input: TimeAxisPlanInput): RawTick[] {
  if (input.mode === 'chronometer') return elapsedTicks(step, input);
  return isSubDay(step)
    ? subDayTicks(input.startMs, input.endMs, step.approxMs, input.timeZone)
    : calendarTicks(step, input);
}

// ---------------------------------------------------------------------------
// Libellés
// ---------------------------------------------------------------------------

/** Date `JJ/MM/AAAA` d'une heure murale. */
function formatWallDate(wallMs: number): string {
  const civil = civilFromDays(floorDiv(wallMs, DAY_MS));
  return `${pad(civil.day)}/${pad(civil.month)}/${formatDateYear(civil.year)}`;
}

/** Libellé calendaire d'une graduation, à partir de son heure murale seule. */
export function formatCalendarAxisLabel(wallMs: number, step: TimeAxisStep): string {
  const dayNumber = floorDiv(wallMs, DAY_MS);
  const civil = civilFromDays(dayNumber);
  switch (step.unit) {
    case 'year': return String(civil.year);
    case 'month': return `${pad(civil.month)}/${formatDateYear(civil.year)}`;
    case 'day': return `${pad(civil.day)}/${pad(civil.month)}/${formatDateYear(civil.year)}`;
    default: break;
  }
  const sinceMidnight = wallMs - dayNumber * DAY_MS;
  // Minuit porte le jour : c'est le repère quand la plage couvre plusieurs jours.
  if (sinceMidnight === 0) return `${pad(civil.day)}/${pad(civil.month)}`;
  const hours = Math.floor(sinceMidnight / HOUR_MS);
  const minutes = Math.floor((sinceMidnight % HOUR_MS) / MINUTE_MS);
  const base = `${pad(hours)}:${pad(minutes)}`;
  if (step.unit === 'hour' || step.unit === 'minute') return base;
  const seconds = Math.floor((sinceMidnight % MINUTE_MS) / SECOND_MS);
  if (step.unit === 'second') return `${base}:${pad(seconds)}`;
  return `${base}:${pad(seconds)}.${pad(sinceMidnight % SECOND_MS, 3)}`;
}

/**
 * Durée écoulée (chronomètre) : de la plus grande unité non nulle jusqu'à
 * l'unité du pas, sans zéros de fin. `0`, `45m`, `1h 30m`, `1j 6h`, `12s 500ms`.
 */
export function formatElapsedAxisLabel(elapsedMs: number, step: TimeAxisStep): string {
  const sign = elapsedMs < 0 ? '-' : '';
  const total = Math.abs(Math.round(elapsedMs));
  if (total === 0) return '0';
  const parts: Array<{ value: number; suffix: string; width: number }> = [
    { value: Math.floor(total / DAY_MS), suffix: 'j', width: 1 },
    { value: Math.floor((total % DAY_MS) / HOUR_MS), suffix: 'h', width: 1 },
    { value: Math.floor((total % HOUR_MS) / MINUTE_MS), suffix: 'm', width: 2 },
    { value: Math.floor((total % MINUTE_MS) / SECOND_MS), suffix: 's', width: 2 },
    { value: total % SECOND_MS, suffix: 'ms', width: 3 },
  ];
  const lastIndex = { day: 1, month: 1, year: 1, hour: 1, minute: 2, second: 3, millisecond: 4 }[step.unit];
  let first = parts.findIndex((part) => part.value > 0);
  if (first < 0 || first > lastIndex) first = lastIndex;
  let last = lastIndex;
  while (last > first && parts[last]!.value === 0) last -= 1;
  const text = parts.slice(first, last + 1)
    .map((part, index) => `${index === 0 ? part.value : pad(part.value, part.width)}${part.suffix}`)
    .join(' ');
  return `${sign}${text}`;
}

function labelOf(tick: RawTick, step: TimeAxisStep, input: TimeAxisPlanInput): string {
  if (input.fixedLabel) return input.fixedLabel(tick.timeMs);
  return input.mode === 'chronometer'
    ? formatElapsedAxisLabel(tick.wallMs, step)
    : formatCalendarAxisLabel(tick.wallMs, step);
}

/** Gabarit de largeur d'un pas calendaire (chiffres de même chasse). */
function calendarLabelTemplate(step: TimeAxisStep, input: TimeAxisPlanInput): string {
  switch (step.unit) {
    case 'millisecond': return '00:00:00.000';
    case 'second': return '00:00:00';
    case 'minute':
    case 'hour': return '00:00';
    case 'day': return '00/00/0000';
    case 'month': return '00/0000';
    case 'year': {
      const a = String(civilFromDays(floorDiv(wallMsOf(input.startMs, input.timeZone), DAY_MS)).year);
      const b = String(civilFromDays(floorDiv(wallMsOf(input.endMs, input.timeZone), DAY_MS)).year);
      return a.length >= b.length ? a : b;
    }
  }
}

/** Largeur du plus long libellé attendu pour un pas. */
function labelWidthForStep(step: TimeAxisStep, input: TimeAxisPlanInput): number {
  if (input.fixedLabel) return input.measureText(input.fixedLabel(input.endMs));
  if (input.mode === 'calendar') return input.measureText(calendarLabelTemplate(step, input));
  // Chronomètre : les deux dernières graduations donnent les libellés les plus longs.
  const t0 = input.t0Ms ?? 0;
  const lastElapsed = Math.floor((input.endMs - t0) / step.approxMs) * step.approxMs;
  return Math.max(
    input.measureText(formatElapsedAxisLabel(lastElapsed, step)),
    input.measureText(formatElapsedAxisLabel(lastElapsed - step.approxMs, step)),
  );
}

/** Écart nécessaire entre deux graduations pour un libellé de cette largeur. */
export function requiredTickGapPx(labelWidth: number, fontSize: number, angleDeg: number): number {
  const bounds = rotatedLabelBounds(labelWidth, fontSize * 1.2, angleDeg, angleDeg === 0 ? 0.5 : angleDeg < 0 ? 1 : 0);
  const footprint = bounds.right - bounds.left;
  return Math.max(TIME_AXIS_MIN_TICK_GAP_PX, (footprint + LABEL_PADDING_PX) * LABEL_SPACING_FACTOR);
}

function isValidInput(input: TimeAxisPlanInput): boolean {
  return Number.isFinite(input.startMs) && Number.isFinite(input.endMs) && input.endMs > input.startMs &&
    Number.isFinite(input.axisLengthPx) && input.axisLengthPx > 0;
}

/**
 * Pas le plus fin dont l'écart en pixels suffit à ses libellés. Ne dépend que
 * de la durée, de la longueur de l'axe et du style des libellés.
 */
export function chooseTimeAxisStep(input: TimeAxisPlanInput): TimeAxisStep | null {
  if (!isValidInput(input)) return null;
  const spanMs = input.endMs - input.startMs;
  const minStepMs = input.minStepMs ?? 0;
  const ladder = timeAxisLadder(input.mode, spanMs);
  for (const step of ladder) {
    if (step.approxMs < minStepMs) continue;
    const gapPx = input.axisLengthPx * step.approxMs / spanMs;
    if (gapPx >= requiredTickGapPx(labelWidthForStep(step, input), input.fontSize, input.labelAngleDeg)) {
      return step;
    }
  }
  return ladder[ladder.length - 1] ?? null;
}

/**
 * Graduations et libellés de `[startMs, endMs]`. `null` pour une plage ou un
 * axe invalides. Sans mémoire : mêmes entrées, même plan.
 */
export function planTimeAxis(input: TimeAxisPlanInput): TimeAxisPlan | null {
  const chosen = chooseTimeAxisStep(input);
  if (!chosen) return null;
  const minStepMs = input.minStepMs ?? 0;
  const ladder = timeAxisLadder(input.mode, input.endMs - input.startMs);
  let index = ladder.findIndex((step) => step.unit === chosen.unit && step.count === chosen.count);
  let step = chosen;
  let raw = rawTicks(step, input);
  // Axe étroit ou saut de pas (15 jours → 1 mois) : au moins deux graduations
  // tant qu'un pas plus fin existe ; l'éclaircissage des libellés fait le reste.
  for (let finer = 0; finer < 4 && raw.length < 2 && index > 0 &&
    ladder[index - 1]!.approxMs >= minStepMs; finer++) {
    index -= 1;
    step = ladder[index]!;
    raw = rawTicks(step, input);
  }
  if (raw.length === 0) {
    // Aucune graduation ronde dans la plage : le début sert de repère.
    const wallMs = input.mode === 'chronometer'
      ? input.startMs - (input.t0Ms ?? 0)
      : wallMsOf(input.startMs, input.timeZone);
    raw = [{ timeMs: input.startMs, wallMs, priority: 0 }];
  }

  const widths = new Map<string, number>();
  const ticks = raw.map((tick): TimeAxisTick => {
    const label = labelOf(tick, step, input);
    let labelWidth = widths.get(label);
    if (labelWidth === undefined) {
      labelWidth = input.measureText(label);
      widths.set(label, labelWidth);
    }
    return { timeMs: tick.timeMs, label, labelWidth, priority: tick.priority };
  });

  const needsContext = input.mode === 'calendar' && !input.fixedLabel && isSubDay(step);
  return {
    step,
    ticks,
    contextLabel: needsContext
      ? formatWallDate(wallMsOf(Math.max(input.startMs, input.endMs - 1), input.timeZone))
      : null,
  };
}
