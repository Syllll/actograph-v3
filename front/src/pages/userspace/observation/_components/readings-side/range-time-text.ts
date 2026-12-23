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

const lastDayOfMonth = (month: number, year: number): number => {
  const date = new Date(Date.UTC(2000, 0, 1));
  date.setUTCFullYear(year, month, 0);
  return date.getUTCDate();
};

/**
 * Saisies abrégées d'une date dans un champ de début ou de fin (masque
 * compris : seuls les chiffres comptent) : une année (`2008`) vaut le
 * 01/01 pour un début et le 31/12 pour une fin ; un mois (`03/2014`) son
 * premier ou son dernier jour. En calendrier, une date sans heure vaut le
 * début ou la fin du jour. Toute autre saisie est rendue telle quelle.
 */
export function expandRangeTimeText(text: string, edge: 'start' | 'end', kind: RangeTimeKind): string {
  if (kind === 'duration') return text;
  const digits = (text ?? '').replace(/\D/g, '');
  let date: string | null = null;
  if (digits.length === 4) {
    date = edge === 'start' ? `01/01/${digits}` : `31/12/${digits}`;
  } else if (digits.length === 6) {
    const month = Number(digits.slice(0, 2));
    const year = Number(digits.slice(2));
    if (month < 1 || month > 12) return text;
    date = `${edge === 'start' ? '01' : pad(lastDayOfMonth(month, year))}/${digits.slice(0, 2)}/${digits.slice(2)}`;
  } else if (digits.length === 8 && kind === 'calendar') {
    date = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  }
  if (!date) return text;
  if (kind === 'date') return date;
  return `${date} ${edge === 'start' ? '00:00:00' : '23:59:59'}`;
}
