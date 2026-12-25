/**
 * Échelle adaptative de l'axe du temps.
 *
 * Une seule échelle de pas « ronds », de la milliseconde aux millénaires. Le
 * pas retenu est le plus fin dont les libellés tiennent à l'aise, avec au plus
 * quatorze libellés sur l'axe et, si possible, au moins cinq : il ne dépend
 * que de la durée visible et de la longueur de l'axe en pixels, jamais du
 * début de la plage. Une fenêtre qui glisse garde donc son pas, et le même
 * axe est retrouvé à l'export ou après un aller-retour de zoom.
 *
 * Mode calendrier : graduations alignées sur l'horloge locale du fuseau de la
 * chronique (minute ronde, minuit, 1er du mois, 1er janvier, années multiples
 * du pas), en calendrier grégorien proleptique. Chaque niveau n'écrit que ce
 * qui change d'une graduation à l'autre (l'année, le mois, le jour, l'heure,
 * la seconde et ses millisecondes) ; le reste est donné une fois, en mention
 * sous les libellés (voir `formatCalendarAxisLabel`, `timeAxisContextLabel`).
 *
 * Mode chronomètre : durées écoulées depuis `t0Ms`, sans fuseau ni calendrier.
 *
 * Module pur : aucune dépendance à PixiJS.
 */
import { civilFromDays, daysFromCivil, formatDateYear, startOfCivilDayMs, wallOffsetMs } from './calendar-ticks.utils';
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
  /** Ce que les libellés ne disent pas (année des jours, date des heures, minute des millisecondes). */
  contextLabel: string | null;
  /**
   * Le pas vient du maintien pendant un geste (`previousStep`) et laisse trop
   * peu d'intervalles dans la plage : à rejouer sans mémoire à la fin du
   * geste. Un pas maintenu qui respecte la densité visée reste affiché.
   */
  heldOutsideTarget: boolean;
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
  /**
   * Pas affiché juste avant, pendant un geste continu (poignée de la réglette
   * tenue). Il est gardé tant qu'il reste acceptable à 25 % près de longueur
   * d'axe : une main qui tremble sur un seuil ne fait pas clignoter l'axe.
   * Absent hors geste : le plan est alors sans mémoire.
   */
  previousStep?: TimeAxisStep | null;
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30.436875 * DAY_MS;
const YEAR_MS = 365.2425 * DAY_MS;

/** Écart minimal entre deux graduations libellées, en px, quel que soit le libellé. */
export const TIME_AXIS_MIN_TICK_GAP_PX = 40;
/** Au plus ce nombre de libellés sur l'axe : au-delà, il se charge sans rien dire de plus. */
export const TIME_AXIS_MAX_LABELS = 14;
/**
 * Sous ce nombre d'intervalles, l'axe est pauvre : le pas plus fin est pris
 * s'il tient sans que ses libellés se touchent.
 */
const TIME_AXIS_MIN_INTERVALS = 4.5;
/** Même marge que l'anti-collision des libellés (`selectNonOverlappingLabels`). */
const LABEL_PADDING_PX = 4;
/** Aération au-delà de la stricte non-collision. */
const LABEL_SPACING_FACTOR = 1.15;
/** Au pas de 12 h, au-delà de cette durée, seuls les minuits sont libellés. */
const NOON_LABELS_UP_TO_MS = 3 * DAY_MS;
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

function floorDiv(value: number, divisor: number): number {
  return Math.floor(value / divisor);
}

// ---------------------------------------------------------------------------
// Rangs d'éclaircissage : des suites de repères emboîtés (chaque repère est un
// multiple du précédent), pour qu'une vue réduite garde un libellé sur deux,
// puis les dizaines, les demi-heures, les heures… et non des multiples
// arbitraires. Seul l'ordre des rangs compte, pas leur valeur.
// ---------------------------------------------------------------------------

/** 2 ms, 10 ms … 1 s, 2 s, 10 s, 30 s, 1 min, 2 min, 10 min, 30 min, 1 h, 2 h, 6 h, 12 h. */
const SUB_DAY_RANK_CHAIN_MS: readonly number[] = [
  2, 10, 20, 100, 200, SECOND_MS, 2 * SECOND_MS, 10 * SECOND_MS, 30 * SECOND_MS, MINUTE_MS, 2 * MINUTE_MS,
  10 * MINUTE_MS, 30 * MINUTE_MS, HOUR_MS, 2 * HOUR_MS, 6 * HOUR_MS, 12 * HOUR_MS,
];
/** Un repère de début (minuit, zéro du chronomètre) passe avant tous les autres. */
const ORIGIN_RANK = 1000;
/** Le 1er du mois passe avant tout autre jour ; janvier avant tout autre mois. */
const FIRST_OF_MONTH_RANK = 10;
const JANUARY_RANK = 3;

/** Nombre de repères de la suite dont `value` est un multiple. */
function chainRank(value: number, chain: readonly number[]): number {
  let rank = 0;
  for (const mark of chain) {
    if (value % mark !== 0) break;
    rank += 1;
  }
  return rank;
}

/** Suite 2, 10, 20, 100, 200, 1 000… : années paires, décennies, siècles. */
function decadeChainRank(value: number): number {
  const n = Math.abs(Math.round(value));
  if (n === 0) return 40;
  let rank = 0;
  for (let power = 1; power <= 1e15; power *= 10) {
    if (n % (2 * power) !== 0) break;
    rank += 1;
    if (n % (10 * power) !== 0) break;
    rank += 1;
  }
  return rank;
}

function subDayRank(sinceMidnightMs: number): number {
  return chainRank(sinceMidnightMs, SUB_DAY_RANK_CHAIN_MS);
}

/** Mois (0 = janvier) : tous, un sur deux, janvier et juillet, janvier, puis les années. */
function monthRank(monthIndexInYear: number, year: number): number {
  if (monthIndexInYear === 0) return JANUARY_RANK + decadeChainRank(year);
  if (monthIndexInYear % 6 === 0) return 2;
  return monthIndexInYear % 2 === 0 ? 1 : 0;
}

/** Jour du mois pour un pas de `count` jours : le 1er, puis 11 et 21, puis un sur deux. */
function dayRank(day: number, count: number, month: number, year: number): number {
  if (day === 1) return FIRST_OF_MONTH_RANK + monthRank(month - 1, year);
  if (count >= 10) return 0;
  if (count === 5) return (day - 1) % 10 === 0 ? 1 : 0;
  // Pas de 1 ou 2 jours : 1-3-5…, 1-5-9…, 1-9-17-25.
  let rank = 0;
  for (let span = 2; span <= 8 && (day - 1) % span === 0; span *= 2) rank += 1;
  return rank;
}

/** Durée écoulée : mêmes repères sous le jour, puis 1, 2, 10, 20, 100… jours. */
function elapsedRank(elapsedMs: number): number {
  if (elapsedMs === 0) return ORIGIN_RANK;
  const subDay = chainRank(Math.abs(elapsedMs), SUB_DAY_RANK_CHAIN_MS);
  if (subDay < SUB_DAY_RANK_CHAIN_MS.length || elapsedMs % DAY_MS !== 0) return subDay;
  return subDay + 1 + decadeChainRank(elapsedMs / DAY_MS);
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
  const civil = civilFromDays(dayNumber);
  // Sans fuseau, l'heure locale de l'appareil : rapide, et elle peut changer
  // en cours de session, donc pas de mémoïsation.
  if (!timeZone) return startOfCivilDayMs(civil.year, civil.month, civil.day);
  let cache = dayStartCaches.get(timeZone);
  if (!cache) {
    cache = new Map();
    dayStartCaches.set(timeZone, cache);
  }
  const cached = cache.get(dayNumber);
  if (cached !== undefined) return cached;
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

/** Premier instant de `]lowMs, highMs]` dont le décalage diffère de `offset` (bornes entières). */
function findOffsetChange(lowMs: number, highMs: number, offset: number, timeZone?: string): number {
  let low = lowMs;
  let high = highMs;
  // 60 passes couvrent toute la plage de `Date` ; la borne évite toute boucle sans fin.
  for (let pass = 0; pass < 60 && high - low > 1; pass++) {
    const middle = low + Math.floor((high - low) / 2);
    if (wallOffsetMs(middle, timeZone) === offset) low = middle;
    else high = middle;
  }
  return high;
}

/** Rang d'un minuit : ancré au jour, pour que les minuits gardés ne dépendent pas de la plage. */
function midnightRank(wallMs: number): number {
  const civil = civilFromDays(floorDiv(wallMs, DAY_MS));
  return ORIGIN_RANK + dayRank(civil.day, 1, civil.month, civil.year);
}

/**
 * Graduations sous le jour, alignées sur l'heure murale. Le décalage du fuseau
 * est vérifié à chaque graduation : à un changement d'heure, la suite reprend
 * à l'instant du changement avec le nouveau décalage. L'heure sautée n'a pas
 * de graduation, l'heure répétée en a deux de même libellé.
 */
function subDayTicks(startMs: number, endMs: number, stepMs: number, timeZone?: string): RawTick[] {
  const ticks: RawTick[] = [];
  let segmentStart = startMs;
  for (let segment = 0; segment < 16 && segmentStart <= endMs; segment++) {
    const offset = wallOffsetMs(segmentStart, timeZone);
    if (!Number.isFinite(offset)) return ticks;
    let lastSameOffset = segmentStart;
    let changeAt: number | null = null;
    for (let wall = Math.ceil((segmentStart + offset) / stepMs) * stepMs;
      wall - offset <= endMs && ticks.length < TIME_AXIS_MAX_TICKS; wall += stepMs) {
      const timeMs = wall - offset;
      if (wallOffsetMs(timeMs, timeZone) !== offset) {
        changeAt = findOffsetChange(lastSameOffset, timeMs, offset, timeZone);
        break;
      }
      lastSameOffset = timeMs;
      const sinceMidnight = wall - floorDiv(wall, DAY_MS) * DAY_MS;
      ticks.push({ timeMs, wallMs: wall, priority: sinceMidnight === 0 ? midnightRank(wall) : subDayRank(sinceMidnight) });
    }
    if (changeAt === null) break;
    segmentStart = changeAt;
  }
  return ticks;
}

function pushDayTick(ticks: RawTick[], dayNumber: number, priority: number, input: TimeAxisPlanInput): void {
  if (ticks.length >= TIME_AXIS_MAX_TICKS) return;
  const timeMs = dayStartMs(dayNumber, input.timeZone);
  if (timeMs < input.startMs || timeMs > input.endMs) return;
  // Jour civil inexistant (changement de date d'un fuseau) : même instant que le jour suivant.
  const previous = ticks[ticks.length - 1];
  if (previous && previous.timeMs >= timeMs) {
    // L'instant commun est le début du jour qui existe : c'est lui qu'on libelle.
    previous.wallMs = dayNumber * DAY_MS;
    return;
  }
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
      pushDayTick(ticks, daysFromCivil(year, 1, 1), decadeChainRank(year), input);
    }
    return ticks;
  }

  const firstMonth = first.year * 12 + (first.month - 1);
  const lastMonth = last.year * 12 + (last.month - 1);
  if (step.unit === 'month') {
    for (let index = floorDiv(firstMonth, count) * count; index <= lastMonth; index += count) {
      const year = floorDiv(index, 12);
      const month = index - year * 12 + 1;
      pushDayTick(ticks, daysFromCivil(year, month, 1), monthRank(month - 1, year), input);
    }
    return ticks;
  }

  // Jours : calés sur le 1er de chaque mois. Un jour à moins de 0,6 pas du
  // 1er suivant est omis (le 31 d'un pas de 2 jours) ; les autres restent,
  // pour ne pas laisser de trou en février (1, 11, 21 puis 1er mars).
  for (let index = firstMonth; index <= lastMonth && ticks.length < TIME_AXIS_MAX_TICKS; index++) {
    const year = floorDiv(index, 12);
    const month = index - year * 12 + 1;
    const length = daysInMonth(year, month);
    const monthStart = daysFromCivil(year, month, 1);
    for (let day = 1; day <= length; day += count) {
      if (day > 1 && (length - day + 1) * 5 < count * 3) break;
      pushDayTick(ticks, monthStart + day - 1, dayRank(day, count, month, year), input);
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
    ticks.push({ timeMs: t0 + k * stepMs, wallMs: k * stepMs, priority: elapsedRank(k * stepMs) });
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

/**
 * Date ou intervalle de dates d'une plage, en heures murales : `12/03/2024`
 * dans un même jour, sinon `12 – 13/03/2024`, `28/02 – 02/03/2024` ou
 * `31/12/2023 – 01/01/2024`, sans répéter ce qui est commun.
 */
export function formatWallDateRange(startWallMs: number, endWallMs: number): string {
  const start = civilFromDays(floorDiv(startWallMs, DAY_MS));
  const end = civilFromDays(floorDiv(endWallMs, DAY_MS));
  const endText = `${pad(end.day)}/${pad(end.month)}/${formatDateYear(end.year)}`;
  if (start.year !== end.year) {
    return `${pad(start.day)}/${pad(start.month)}/${formatDateYear(start.year)} – ${endText}`;
  }
  if (start.month !== end.month) return `${pad(start.day)}/${pad(start.month)} – ${endText}`;
  if (start.day !== end.day) return `${pad(start.day)} – ${endText}`;
  return endText;
}

/** Options d'un libellé calendaire. */
export interface CalendarAxisLabelOptions {
  /** Graduations hors minuit sans libellé (pas de 12 h sur plusieurs jours). */
  midnightOnly?: boolean;
}

/**
 * Libellé calendaire d'une graduation, à partir de son heure murale seule.
 * Chaque niveau n'écrit que ce qui change d'une graduation à l'autre, et le
 * repère du niveau supérieur prend sa place quand il tombe sur la graduation :
 *
 * - années `2024` ; mois `03/2024` ;
 * - jours `12/03`, le 1er janvier porte l'année (`2025`) ;
 * - heures et minutes `14:05`, secondes `14:05:30`, minuit porte le jour (`13/03`) ;
 * - millisecondes `30.250`, la minute ronde porte l'heure (`14:06`).
 *
 * Le reste (année des jours, date des heures, minute des millisecondes) est
 * donné une fois par la mention de l'axe (`timeAxisContextLabel`).
 */
export function formatCalendarAxisLabel(
  wallMs: number,
  step: TimeAxisStep,
  options: CalendarAxisLabelOptions = {},
): string {
  const dayNumber = floorDiv(wallMs, DAY_MS);
  const civil = civilFromDays(dayNumber);
  switch (step.unit) {
    case 'year': return String(civil.year);
    case 'month': return `${pad(civil.month)}/${formatDateYear(civil.year)}`;
    case 'day':
      return civil.day === 1 && civil.month === 1
        ? formatDateYear(civil.year)
        : `${pad(civil.day)}/${pad(civil.month)}`;
    default: break;
  }
  const sinceMidnight = wallMs - dayNumber * DAY_MS;
  // Minuit porte le jour : c'est le repère quand la plage couvre plusieurs jours.
  if (sinceMidnight === 0) return `${pad(civil.day)}/${pad(civil.month)}`;
  if (options.midnightOnly) return '';
  const hours = Math.floor(sinceMidnight / HOUR_MS);
  const minutes = Math.floor((sinceMidnight % HOUR_MS) / MINUTE_MS);
  const base = `${pad(hours)}:${pad(minutes)}`;
  if (step.unit === 'hour' || step.unit === 'minute') return base;
  const seconds = Math.floor((sinceMidnight % MINUTE_MS) / SECOND_MS);
  if (step.unit === 'second') return `${base}:${pad(seconds)}`;
  const milliseconds = sinceMidnight % SECOND_MS;
  // La minute ronde porte l'heure : repère quand la plage passe d'une minute à l'autre.
  if (seconds === 0 && milliseconds === 0) return base;
  return `${pad(seconds)}.${pad(milliseconds, 3)}`;
}

/** `JJ/MM/AAAA hh:mn` d'une heure murale. */
function formatWallMinute(wallMs: number, withDate: boolean): string {
  const dayNumber = floorDiv(wallMs, DAY_MS);
  const civil = civilFromDays(dayNumber);
  const sinceMidnight = wallMs - dayNumber * DAY_MS;
  const time = `${pad(Math.floor(sinceMidnight / HOUR_MS))}:${pad(Math.floor((sinceMidnight % HOUR_MS) / MINUTE_MS))}`;
  return withDate ? `${pad(civil.day)}/${pad(civil.month)}/${formatDateYear(civil.year)} ${time}` : time;
}

/**
 * Mention de l'axe : ce que les libellés d'un pas ne disent pas, pour la plage
 * `[startWallMs, endWallMs]` (heures murales). `null` quand ils disent tout
 * (mois, années).
 *
 * - jours : l'année, ou les deux années (`2024 – 2025`) ;
 * - heures, minutes, secondes : la date ou l'intervalle de dates ;
 * - millisecondes : la date et la minute (`12/03/2024 14:05`, ou
 *   `12/03/2024 14:05 – 14:06`).
 */
export function timeAxisContextLabel(step: TimeAxisStep, startWallMs: number, endWallMs: number): string | null {
  const startDay = floorDiv(startWallMs, DAY_MS);
  const endDay = floorDiv(endWallMs, DAY_MS);
  switch (step.unit) {
    case 'year':
    case 'month': return null;
    case 'day': {
      const startYear = formatDateYear(civilFromDays(startDay).year);
      const endYear = formatDateYear(civilFromDays(endDay).year);
      return startYear === endYear ? startYear : `${startYear} – ${endYear}`;
    }
    case 'millisecond': {
      const start = formatWallMinute(startWallMs, true);
      if (floorDiv(startWallMs, MINUTE_MS) === floorDiv(endWallMs, MINUTE_MS)) return start;
      return `${start} – ${formatWallMinute(endWallMs, startDay !== endDay)}`;
    }
    default: return formatWallDateRange(startWallMs, endWallMs);
  }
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
  const shown = parts.slice(first, last + 1);
  // Durée plus courte que l'unité du pas : zéro, sans unité ni signe.
  if (shown.every((part) => part.value === 0)) return '0';
  const text = shown
    .map((part, index) => `${index === 0 ? part.value : pad(part.value, part.width)}${part.suffix}`)
    .join(' ');
  return `${sign}${text}`;
}

function labelOf(tick: RawTick, step: TimeAxisStep, input: TimeAxisPlanInput): string {
  if (input.fixedLabel) return input.fixedLabel(tick.timeMs);
  if (input.mode === 'chronometer') return formatElapsedAxisLabel(tick.wallMs, step);
  // Au pas de 12 h sur plusieurs jours, un libellé sur deux serait « 12:00 » :
  // seuls les minuits (les jours) sont écrits, midi reste une graduation.
  const midnightOnly = step.unit === 'hour' && step.count === 12 &&
    input.endMs - input.startMs > NOON_LABELS_UP_TO_MS;
  return formatCalendarAxisLabel(tick.wallMs, step, { midnightOnly });
}

/** Gabarit de largeur d'un pas calendaire (chiffres de même chasse). */
function calendarLabelTemplate(step: TimeAxisStep, input: TimeAxisPlanInput): string {
  switch (step.unit) {
    case 'millisecond': return '00.000';
    case 'second': return '00:00:00';
    case 'minute':
    case 'hour':
    case 'day': return '00:00';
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

/** Largeur occupée sur l'axe par un libellé incliné, marge de non-collision comprise. */
export function minimumTickGapPx(labelWidth: number, fontSize: number, angleDeg: number): number {
  const bounds = rotatedLabelBounds(labelWidth, fontSize * 1.2, angleDeg, angleDeg === 0 ? 0.5 : angleDeg < 0 ? 1 : 0);
  const footprint = bounds.right - bounds.left;
  // À plat, les libellés se suivent sur une ligne : un blanc d'un demi-cadratin au moins.
  const padding = angleDeg === 0 ? Math.max(LABEL_PADDING_PX, fontSize * 0.6) : LABEL_PADDING_PX;
  return footprint + padding;
}

/**
 * Écart confortable entre deux graduations pour un libellé de cette largeur :
 * le libellé et 15 % d'air, au moins `TIME_AXIS_MIN_TICK_GAP_PX`, et assez
 * pour ne pas dépasser `TIME_AXIS_MAX_LABELS` libellés sur l'axe.
 */
export function requiredTickGapPx(
  labelWidth: number,
  fontSize: number,
  angleDeg: number,
  axisLengthPx = 0,
): number {
  return Math.max(
    TIME_AXIS_MIN_TICK_GAP_PX,
    minimumTickGapPx(labelWidth, fontSize, angleDeg) * LABEL_SPACING_FACTOR,
    axisLengthPx / TIME_AXIS_MAX_LABELS,
  );
}

/** Bornes entières : `Date` tronque de toute façon, et la recherche d'un changement d'heure le suppose. */
function withIntegerBounds(input: TimeAxisPlanInput): TimeAxisPlanInput {
  const startMs = Math.floor(input.startMs);
  const endMs = Math.ceil(input.endMs);
  return startMs === input.startMs && endMs === input.endMs ? input : { ...input, startMs, endMs };
}

function isValidAxis(input: TimeAxisPlanInput): boolean {
  return Number.isFinite(input.startMs) && Number.isFinite(input.endMs) &&
    Number.isFinite(input.axisLengthPx) && input.axisLengthPx > 0;
}

function isValidInput(input: TimeAxisPlanInput): boolean {
  return isValidAxis(input) && input.endMs > input.startMs;
}

/** Bande de maintien du pas pendant un geste, en rapport d'écart entre graduations. */
const STEP_HYSTERESIS_RATIO = 1.25;

/**
 * Indice du pas confortable : le plus fin dont l'écart en pixels (multiplié
 * par `gapScale`, pour la bande de maintien) atteint l'écart confortable de
 * ses libellés. S'il laisse l'axe pauvre (moins de 4,5 intervalles) et que le
 * pas plus fin tient sans que ses libellés se touchent, c'est celui-là.
 */
function comfortableStepIndex(input: TimeAxisPlanInput, ladder: readonly TimeAxisStep[], gapScale: number): number {
  const spanMs = input.endMs - input.startMs;
  const minStepMs = input.minStepMs ?? 0;
  const gapOf = (step: TimeAxisStep) => (input.axisLengthPx * step.approxMs / spanMs) * gapScale;
  let index = ladder.length - 1;
  for (let candidate = 0; candidate < ladder.length; candidate++) {
    const step = ladder[candidate]!;
    if (step.approxMs < minStepMs) continue;
    const comfortable = requiredTickGapPx(labelWidthForStep(step, input), input.fontSize, input.labelAngleDeg,
      input.axisLengthPx);
    if (gapOf(step) >= comfortable) {
      index = candidate;
      break;
    }
  }
  const finer = index > 0 ? ladder[index - 1]! : null;
  if (finer && finer.approxMs >= minStepMs && spanMs / ladder[index]!.approxMs < TIME_AXIS_MIN_INTERVALS &&
    gapOf(finer) >= minimumTickGapPx(labelWidthForStep(finer, input), input.fontSize, input.labelAngleDeg)) {
    index -= 1;
  }
  return index;
}

/**
 * Indice dans l'échelle du pas retenu : le pas confortable (voir
 * `comfortableStepIndex`). Sur un axe étroit où il ne tiendrait pas deux fois
 * dans la plage, un pas plus fin est pris (l'éclaircissage des libellés fait
 * le reste). Ne dépend que de la durée, de la longueur de l'axe et du style
 * des libellés, jamais du début de la plage. Pendant un geste
 * (`previousStep`), le pas précédent est gardé tant qu'il reste dans la bande
 * de maintien ; `heldOutsideTarget` dit alors s'il sort de la densité visée.
 */
function chooseStepIndex(
  input: TimeAxisPlanInput,
  ladder: readonly TimeAxisStep[],
): { index: number; heldOutsideTarget: boolean } {
  const spanMs = input.endMs - input.startMs;
  const minStepMs = input.minStepMs ?? 0;
  let index = comfortableStepIndex(input, ladder, 1);
  let heldOutsideTarget = false;
  const previous = input.previousStep;
  if (previous) {
    const previousIndex = ladder.findIndex((step) => step.unit === previous.unit && step.count === previous.count);
    if (previousIndex >= 0 && previousIndex !== index && previous.approxMs >= minStepMs) {
      const finest = comfortableStepIndex(input, ladder, STEP_HYSTERESIS_RATIO);
      const coarsest = comfortableStepIndex(input, ladder, 1 / STEP_HYSTERESIS_RATIO);
      if (previousIndex >= finest && previousIndex <= coarsest) {
        index = previousIndex;
        // Maintenu, mais trop peu d'intervalles pour la densité visée. Du côté
        // serré, la bande de maintien borne déjà l'écart : rien à rejouer.
        heldOutsideTarget = spanMs / ladder[index]!.approxMs < TIME_AXIS_MIN_INTERVALS;
      }
    }
  }
  for (let finer = 0; finer < 4 && index > 0 && spanMs / ladder[index]!.approxMs < 2 &&
    ladder[index - 1]!.approxMs >= minStepMs; finer++) {
    index -= 1;
  }
  return { index, heldOutsideTarget };
}

/** Pas retenu pour une plage (voir `chooseStepIndex`), `null` pour une plage ou un axe invalides. */
export function chooseTimeAxisStep(rawInput: TimeAxisPlanInput): TimeAxisStep | null {
  const input = withIntegerBounds(rawInput);
  if (!isValidInput(input)) return null;
  const ladder = timeAxisLadder(input.mode, input.endMs - input.startMs);
  return ladder[chooseStepIndex(input, ladder).index] ?? null;
}

/** Graduation unique au début de la plage, quand aucun instant rond n'y tombe. */
function startTick(input: TimeAxisPlanInput): RawTick {
  const wallMs = input.mode === 'chronometer'
    ? input.startMs - (input.t0Ms ?? 0)
    : wallMsOf(input.startMs, input.timeZone);
  return { timeMs: input.startMs, wallMs, priority: 0 };
}

/**
 * Graduations et libellés de `[startMs, endMs]`. Sans mémoire : mêmes entrées,
 * même plan. Une plage de durée nulle (chronique tout juste démarrée) reçoit
 * une seule graduation, à la seconde, ou au jour quand le format ne descend pas
 * sous le jour. `null` pour une plage ou un axe invalides.
 */
export function planTimeAxis(rawInput: TimeAxisPlanInput): TimeAxisPlan | null {
  const input = withIntegerBounds(rawInput);
  if (!isValidAxis(input) || input.endMs < input.startMs) return null;

  let step: TimeAxisStep;
  let raw: RawTick[];
  let heldOutsideTarget = false;
  if (input.endMs === input.startMs) {
    step = makeStep((input.minStepMs ?? 0) >= DAY_MS ? 'day' : 'second', 1);
    raw = [startTick(input)];
  } else {
    const ladder = timeAxisLadder(input.mode, input.endMs - input.startMs);
    const choice = chooseStepIndex(input, ladder);
    step = ladder[choice.index]!;
    heldOutsideTarget = choice.heldOutsideTarget;
    raw = rawTicks(step, input);
  }
  // Aucun instant rond dans la plage : le début sert de repère. En durée,
  // il est donné à la seconde, plus parlante qu'un pas tronqué (« 0h »).
  let fallbackStep: TimeAxisStep | null = null;
  if (raw.length === 0) {
    raw = [startTick(input)];
    if (input.mode === 'chronometer' && step.unit !== 'millisecond' && step.unit !== 'second') {
      fallbackStep = makeStep('second', 1);
    }
  }

  const widths = new Map<string, number>();
  const ticks = raw.map((tick): TimeAxisTick => {
    const label = labelOf(tick, fallbackStep ?? step, input);
    let labelWidth = widths.get(label);
    if (labelWidth === undefined) {
      labelWidth = input.measureText(label);
      widths.set(label, labelWidth);
    }
    return { timeMs: tick.timeMs, label, labelWidth, priority: tick.priority };
  });

  const needsContext = input.mode === 'calendar' && !input.fixedLabel;
  return {
    step,
    ticks,
    heldOutsideTarget,
    // Un jour qui commence pile à la fin de la plage n'en fait pas partie.
    contextLabel: needsContext
      ? timeAxisContextLabel(
        step,
        wallMsOf(input.startMs, input.timeZone),
        wallMsOf(Math.max(input.startMs, input.endMs - 1), input.timeZone),
      )
      : null,
  };
}
