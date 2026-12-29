import {
  EXCHANGE_CHRONOMETER_ZERO_MS,
  getCalendarDateParts,
  getLocalTimeZone,
  getObservationTimeZone,
  isExchangeCalendarTime,
  parseCalendarDateTimeInTimeZone,
} from '@actograph/core';
import type { Door } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { quote } from './names';

/**
 * Heures échangées avec l'IA. Elle lit et envoie l'heure de la montre dans le
 * fuseau de la chronique, ou une durée écoulée : elle ne calcule jamais un
 * décalage, qu'elle se tromperait à compter les nuits de changement d'heure
 * sans que rien ne le montre.
 */
export type Clock =
  | {
      mode: 'calendar';
      timeZone: string;
      /**
       * `stored` : enregistré dans la chronique. `computer` : celui du poste,
       * comme l'application de bureau. `utc` : inconnu ; sur le web, le fuseau
       * du serveur ne dit rien de l'utilisateur.
       */
      timeZoneSource: 'stored' | 'computer' | 'utc';
    }
  | { mode: 'chronometer' };

export function clockOf(
  chronicle: { mode: 'calendar' | 'chronometer'; meta?: unknown },
  door: Door,
): Clock {
  if (chronicle.mode === 'chronometer') return { mode: 'chronometer' };
  const stored = getObservationTimeZone(chronicle.meta);
  if (stored) {
    return { mode: 'calendar', timeZone: stored, timeZoneSource: 'stored' };
  }
  return door === 'desktop'
    ? {
        mode: 'calendar',
        timeZone: getLocalTimeZone(),
        timeZoneSource: 'computer',
      }
    : { mode: 'calendar', timeZone: 'UTC', timeZoneSource: 'utc' };
}

/** Champs `mode`, `timeZone` et avertissement, communs à toutes les réponses. */
export function describeClock(clock: Clock): Record<string, unknown> {
  if (clock.mode === 'chronometer') return { mode: clock.mode };
  const { mode, timeZone, timeZoneSource } = clock;
  return {
    mode,
    timeZone,
    timeZoneSource,
    ...(timeZoneSource === 'computer' && {
      timeZoneNote:
        "No time zone is stored in this chronicle. Local times use this computer's time zone, as the application does.",
    }),
    ...(timeZoneSource === 'utc' && {
      timeZoneNote:
        'No time zone is stored in this chronicle. Local times are shown in UTC and may differ from what the user sees: ask the user for the time zone before quoting them.',
    }),
  };
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0');
const fraction = (ms: number) => (ms ? `.${pad(ms, 3)}` : '');

/** `2026-12-14 09:05:12` (et `.250` s'il le faut), dans ce fuseau. */
export function formatLocal(ms: number, timeZone: string): string {
  const p = getCalendarDateParts(new Date(ms), timeZone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(
    p.minute,
  )}:${pad(p.second)}${fraction(p.millisecond)}`;
}

/** Durée `HH:MM:SS` ; les heures dépassent 24 sans devenir des jours. */
export function formatDuration(ms: number): string {
  const total = Math.abs(Math.round(ms));
  const seconds = Math.floor(total / 1000);
  return `${ms < 0 && total ? '-' : ''}${pad(Math.floor(seconds / 3600))}:${pad(
    Math.floor(seconds / 60) % 60,
  )}:${pad(seconds % 60)}${fraction(total % 1000)}`;
}

/** Durée écoulée depuis l'origine des chroniques en mode chronomètre. */
export const elapsedMs = (ms: number): number =>
  ms - EXCHANGE_CHRONOMETER_ZERO_MS;

/** Un instant, sous la forme que l'IA peut renvoyer telle quelle. */
export function formatTime(ms: number, clock: Clock): string {
  return clock.mode === 'chronometer'
    ? formatDuration(elapsedMs(ms))
    : formatLocal(ms, clock.timeZone);
}

/** Champs de temps d'un relevé, d'une borne ou d'une annotation. */
export function timeFields(ms: number, clock: Clock): Record<string, unknown> {
  return clock.mode === 'chronometer'
    ? { elapsed: formatTime(ms, clock), elapsedMs: elapsedMs(ms) }
    : { local: formatTime(ms, clock), instant: new Date(ms).toISOString() };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2}(?:\.\d{1,3})?)?(?:(Z|[+-]\d{2}):?(\d{2})?)?$/;
const ELAPSED = /^(\d{1,7}):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?$/;
const MINUTE_MS = 60_000;

/**
 * Instant envoyé par l'IA : heure locale (secondes facultatives), instant avec
 * son décalage, ou date seule, lue à midi comme dans l'application. En mode
 * chronomètre, `HH:MM:SS`, ou un nombre entier de millisecondes.
 */
export function parseTime(
  value: string | number,
  clock: Clock,
  field: string,
): Date {
  if (clock.mode === 'chronometer') return parseElapsed(value, field);
  const text = String(value).trim();
  return parseCalendar(DATE.test(text) ? `${text} 12:00` : text, clock, field);
}

/**
 * Borne d'une période, comprise dedans. Une date seule couvre le jour entier
 * dans le fuseau de la chronique.
 */
export function parsePeriodBound(
  value: string,
  clock: Clock,
  side: 'from' | 'to',
  field: string = side,
): Date {
  const text = value.trim();
  if (clock.mode === 'chronometer' || !DATE.test(text)) {
    return parseTime(text, clock, field);
  }
  parseCalendar(`${text} 12:00`, clock, field);
  if (side === 'from') return startOfDay(text, clock.timeZone);
  const next = new Date(`${text}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const nextDay = startOfDay(next.toISOString().slice(0, 10), clock.timeZone);
  return new Date(nextDay.getTime() - 1);
}

/** Dans certains fuseaux, le changement d'heure supprime minuit. */
export function startOfDay(day: string, timeZone: string): Date {
  for (let minutes = 0; minutes <= 180; minutes += 30) {
    const time = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    const date = parseCalendarDateTimeInTimeZone(`${day} ${time}`, timeZone);
    if (date) return date;
  }
  return new Date(`${day}T00:00:00Z`);
}

function parseCalendar(
  text: string,
  { timeZone }: { timeZone: string },
  field: string,
): Date {
  const match = DATE_TIME.exec(text);
  // `Z` ne prend pas de minutes, un décalage les exige.
  const offset = match?.[4];
  const badOffset = offset && (offset === 'Z') === (match?.[5] !== undefined);
  const wall = match && `${match[1]}T${match[2]}${match[3] ?? ':00'}`;
  if (!match || badOffset || !isExchangeCalendarTime(`${wall}Z`)) {
    throw invalidTime(
      field,
      text,
      'Send the local clock time of the chronicle, such as "2026-12-14 09:05" or "2026-12-14 09:05:12", or an instant with its offset, such as "2026-12-14T09:05:00+01:00".',
    );
  }
  if (offset) {
    const zone = offset === 'Z' ? 'Z' : `${offset}:${match[5]}`;
    if (!isExchangeCalendarTime(`${wall}${zone}`)) {
      throw invalidTime(field, text, 'Its UTC offset is not valid.');
    }
    return new Date(`${wall}${zone}`);
  }
  const wallText = wall as string;
  const first = parseCalendarDateTimeInTimeZone(wallText, timeZone, 'earlier');
  const last = parseCalendarDateTimeInTimeZone(wallText, timeZone, 'later');
  if (!first || !last) {
    throw new McpToolError(
      'NONEXISTENT_TIME',
      `${field}: ${quote(
        text,
      )} does not exist in ${timeZone}: the clocks were put forward and skipped this time. Check the time with the user, or send the time the clock showed after the change.`,
      { field },
    );
  }
  if (first.getTime() !== last.getTime()) {
    const suggestions = [first, last].map((date) => withOffset(date, timeZone));
    throw new McpToolError(
      'AMBIGUOUS_TIME',
      `${field}: ${quote(
        text,
      )} happens twice in ${timeZone}: the clocks were put back. Send "${
        suggestions[0]
      }" for the first or "${suggestions[1]}" for the second.`,
      { field, suggestions },
    );
  }
  return first;
}

/** Heure locale suivie de son décalage : `2026-12-14T09:05:00+01:00`. */
export function withOffset(date: Date, timeZone: string): string {
  const local = formatLocal(date.getTime(), timeZone).replace(' ', 'T');
  const wallMs = Date.parse(`${local}Z`);
  const minutes = (wallMs - date.getTime()) / MINUTE_MS;
  // Les heures solaires d'avant 1911 ont un décalage en secondes.
  if (!Number.isInteger(minutes)) return date.toISOString();
  const size = Math.abs(minutes);
  return `${local}${minutes < 0 ? '-' : '+'}${pad(Math.floor(size / 60))}:${pad(
    size % 60,
  )}`;
}

function parseElapsed(value: string | number, field: string): Date {
  let ms = NaN;
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 0) ms = value;
  } else {
    const match = ELAPSED.exec(value.trim());
    if (match) {
      const [, hours, minutes, seconds, rest = ''] = match;
      ms =
        ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 +
        Number(rest.padEnd(3, '0'));
    }
  }
  const date = new Date(EXCHANGE_CHRONOMETER_ZERO_MS + ms);
  if (!Number.isFinite(date.getTime())) {
    throw invalidTime(
      field,
      String(value),
      'This chronicle uses elapsed times (chronometer mode). Send "HH:MM:SS" with an optional ".mmm", for example "00:09:05" for 9 min 5 s.',
    );
  }
  return date;
}

const invalidTime = (field: string, value: string, help: string) =>
  new McpToolError(
    'INVALID_TIME',
    `${field}: ${quote(value)} is not a time ActoGraph can read. ${help}`,
    { field },
  );
