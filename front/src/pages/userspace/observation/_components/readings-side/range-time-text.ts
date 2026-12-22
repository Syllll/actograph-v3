import {
  formatCalendarDateTime,
  parseCalendarDateAtNoonInTimeZone,
  parseCalendarDateTimeInTimeZone,
} from '@actograph/core';

/**
 * Saisie d'un instant dans les dialogues de plage, sans dépendance à la
 * chronique ouverte : tout passe par les props.
 * - `calendar` : `JJ/MM/AAAA HH:mm:ss` dans le fuseau de la chronique ;
 * - `date` : `JJ/MM/AAAA`, enregistré à midi dans ce fuseau (dates seules) ;
 * - `duration` : `Nj HH:mm:ss` depuis l'origine du chronomètre.
 */
export type RangeTimeKind = 'calendar' | 'date' | 'duration';

export interface RangeTimeOptions {
  kind: RangeTimeKind;
  timeZone: string;
  /** Origine du chronomètre (kind `duration`). */
  durationOrigin?: Date | null;
}

export const RANGE_TIME_MASKS: Record<RangeTimeKind, string> = {
  calendar: '##/##/#### ##:##:##',
  date: '##/##/####',
  duration: '#####j ##:##:##',
};

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

export function formatRangeTime(date: Date | null | undefined, options: RangeTimeOptions): string {
  if (!date || !Number.isFinite(date.getTime())) return '';
  if (options.kind === 'date') return formatCalendarDateTime(date, options.timeZone, 'DD/MM/YYYY');
  if (options.kind === 'calendar') return formatCalendarDateTime(date, options.timeZone, 'DD/MM/YYYY HH:mm:ss');
  const origin = options.durationOrigin?.getTime() ?? 0;
  const total = Math.max(0, Math.floor((date.getTime() - origin) / 1000));
  const days = Math.floor(total / 86400);
  return `${pad(days, 5)}j ${pad(Math.floor(total / 3600) % 24)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

export function parseRangeTime(text: string, options: RangeTimeOptions): Date | null {
  const trimmed = (text ?? '').trim();
  if (options.kind === 'date') return parseCalendarDateAtNoonInTimeZone(trimmed, options.timeZone);
  if (options.kind === 'calendar') {
    if (!/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/.test(trimmed)) return null;
    return parseCalendarDateTimeInTimeZone(trimmed, options.timeZone);
  }
  const match = /^(\d{1,5})j (\d{2}):(\d{2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const [days, hours, minutes, seconds] = match.slice(1).map(Number);
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  const origin = options.durationOrigin?.getTime() ?? 0;
  return new Date(origin + ((days * 24 + hours) * 60 + minutes) * 60_000 + seconds * 1000);
}

/**
 * Relit un champ : un texte inchangé garde l'instant d'origine (sans perdre
 * les millisecondes ni l'heure d'une date seule), sinon il est analysé.
 */
export function readRangeTimeField(
  text: string,
  initial: Date | null | undefined,
  options: RangeTimeOptions,
): Date | null {
  if (initial && text === formatRangeTime(initial, options)) return initial;
  return parseRangeTime(text, options);
}
