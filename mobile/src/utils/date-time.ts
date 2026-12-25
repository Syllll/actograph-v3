/**
 * Date-time helpers for mobile readings.
 *
 * New readings use UTC. Calendar display uses the observation's origin
 * timezone when available, or the device timezone for legacy chronicles.
 */

import { formatCalendarDateTime, getCalendarDateParts, TimeDisplayFormatEnum } from '@actograph/core';
import { dateToElapsedMs } from './chronicle-recording';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function pad3(value: number): string {
  return String(value).padStart(3, '0');
}

export function toAbsoluteDateTimeString(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}.${pad3(date.getMilliseconds())}`;
}

/** Store the actual instant, independently of the device timezone. */
export function toReadingDateTimeString(date: Date): string {
  return date.toISOString();
}

export function toAbsoluteTimeString(
  dateLike: Date | string,
  withMilliseconds = true,
  timeZone?: string
): string {
  const date = dateLike instanceof Date ? dateLike : new Date(dateLike);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const parts = getCalendarDateParts(date, timeZone);
  const hh = pad2(parts.hour);
  const mm = pad2(parts.minute);
  const ss = pad2(parts.second);

  if (!withMilliseconds) {
    return `${hh}:${mm}:${ss}`;
  }

  return `${hh}:${mm}:${ss}.${pad3(parts.millisecond)}`;
}

/** Durée `hh:mm:ss.mmm` ; les heures ne reviennent pas à zéro après 24 h. */
export function toElapsedTimeString(elapsedMs: number): string {
  if (!Number.isFinite(elapsedMs)) return '';
  const total = Math.abs(Math.round(elapsedMs));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor(total / 60_000) % 60;
  const seconds = Math.floor(total / 1000) % 60;
  return `${elapsedMs < 0 ? '-' : ''}${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}.${pad3(total % 1000)}`;
}

/** Ce que montre la liste des relevés pour chaque instant. */
export interface ReadingTimeDisplay {
  /** Titre de la colonne. */
  label: 'Durée' | 'Date' | 'Date et heure' | 'Heure';
  format: (date: string) => string;
}

/**
 * Affichage des instants d'une chronique, relevés déjà triés : une durée au chronomètre, la date
 * seule si la chronique est réglée ainsi, la date et l'heure si ses relevés
 * tiennent sur plusieurs jours, l'heure sinon.
 */
export function getReadingTimeDisplay(
  readings: readonly { date: string }[],
  options: { elapsed: boolean; timeZone?: string; timeDisplayFormat?: unknown },
): ReadingTimeDisplay {
  if (options.elapsed) {
    return { label: 'Durée', format: (date) => toElapsedTimeString(dateToElapsedMs(date)) };
  }

  const toDay = (date: string) => formatCalendarDateTime(date, options.timeZone, 'DD/MM/YYYY');
  if (options.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly) {
    return { label: 'Date', format: toDay };
  }

  const toTime = (date: string) => toAbsoluteTimeString(date, true, options.timeZone);
  const first = readings[0];
  const last = readings[readings.length - 1];
  return first && toDay(first.date) !== toDay(last.date)
    ? { label: 'Date et heure', format: (date) => `${toDay(date)} ${toTime(date)}` }
    : { label: 'Heure', format: toTime };
}
