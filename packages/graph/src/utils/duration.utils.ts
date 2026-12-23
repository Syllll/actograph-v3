/**
 * Duration management utilities
 */

import { getCalendarDateParts, isValidTimeZone, TimeDisplayFormatEnum } from '@actograph/core';

export interface DurationParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  milliseconds: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Converts milliseconds to duration parts
 */
export function millisecondsToParts(milliseconds: number): DurationParts {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const ms = milliseconds % 1000;
  
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  
  return {
    days,
    hours,
    minutes,
    seconds,
    milliseconds: Math.floor(ms),
  };
}

/**
 * Formats duration in compact format: "Xj Yh Zm Ws Vms"
 */
export function formatCompact(milliseconds: number): string {
  const parts = millisecondsToParts(milliseconds);
  const components: string[] = [];
  
  if (parts.days > 0) {
    components.push(`${parts.days}j`);
  }
  if (parts.hours > 0) {
    components.push(`${parts.hours}h`);
  }
  if (parts.minutes > 0) {
    components.push(`${parts.minutes}m`);
  }
  if (parts.seconds > 0) {
    components.push(`${parts.seconds}s`);
  }
  if (parts.milliseconds > 0 || components.length === 0) {
    components.push(`${parts.milliseconds}ms`);
  }
  
  return components.join(' ');
}

/**
 * Formats duration from a Date difference (date - t0)
 */
export function formatFromDate(date: Date, t0: Date): string {
  const milliseconds = date.getTime() - t0.getTime();
  return formatCompact(milliseconds);
}

/** Précision de l'heure affichée au survol, selon l'échelle de l'axe. */
export type HoverTimePrecision = 'day' | 'minute' | 'second' | 'millisecond';

/**
 * Libellé de survol en mode calendrier, format automatique :
 * `JJ-MM-AAAA HH:mm:ss,SSS`, dans le fuseau de la chronique. La précision suit
 * l'échelle de l'axe : sur des années, l'heure sous le curseur n'a pas de sens
 * (un pixel vaut des jours). L'année est toujours sur quatre chiffres.
 */
export function formatCalendarAutoHover(
  date: Date,
  timeZone?: string,
  precision: HoverTimePrecision = 'millisecond',
): string {
  const validTimeZone = timeZone && isValidTimeZone(timeZone) ? timeZone : undefined;
  const parts = getCalendarDateParts(date, validTimeZone);
  if (!Number.isFinite(parts.year)) return '';
  const year = parts.year < 0 ? `-${String(-parts.year).padStart(4, '0')}` : String(parts.year).padStart(4, '0');
  const day = `${pad2(parts.day)}-${pad2(parts.month)}-${year}`;
  if (precision === 'day') return day;
  const minute = `${day} ${pad2(parts.hour)}:${pad2(parts.minute)}`;
  if (precision === 'minute') return minute;
  const second = `${minute}:${pad2(parts.second)}`;
  if (precision === 'second') return second;
  return `${second},${String(parts.millisecond).padStart(3, '0')}`;
}

/** Toutes les valeurs de TimeDisplayFormatEnum sauf Auto (échelle adaptative : time-axis-scale.utils). */
export type FixedTimeDisplayFormat = Exclude<TimeDisplayFormatEnum, TimeDisplayFormatEnum.Auto>;

/**
 * Formate une date absolue (mode calendrier) selon une granularité fixe
 * choisie par l'utilisateur (réglage "Format d'affichage du temps" du
 * graphe). N'est appelée que lorsque le format n'est pas `Auto` (échelle
 * adaptative : voir time-axis-scale.utils).
 */
export function formatCalendarFixed(date: Date, format: FixedTimeDisplayFormat, timeZone?: string): string {
  const parts = getCalendarDateParts(date, timeZone);
  const dd = pad2(parts.day);
  const MM = pad2(parts.month);
  const yyyy = String(parts.year);
  const HH = pad2(parts.hour);
  const mm = pad2(parts.minute);
  const ss = pad2(parts.second);
  const SSS = String(parts.millisecond).padStart(3, '0');

  switch (format) {
    case TimeDisplayFormatEnum.Full:
      return `${dd}.${MM}.${yyyy} ${HH}:${mm}:${ss}:${SSS}`;
    case TimeDisplayFormatEnum.DateOnly:
      return `${dd}.${MM}.${yyyy}`;
    case TimeDisplayFormatEnum.HourMinute:
      return `${HH}:${mm}`;
    case TimeDisplayFormatEnum.HourMinuteSecond:
      return `${HH}:${mm}:${ss}`;
    case TimeDisplayFormatEnum.MinuteSecond:
      return `${mm}:${ss}`;
    case TimeDisplayFormatEnum.Second:
      return ss;
    case TimeDisplayFormatEnum.MinuteSecondMs:
      return `${mm}:${ss}:${SSS}`;
  }
}

/**
 * Notation courte d'un format fixe, affichée en mention sous la flèche de
 * fin d'axe X (mode calendrier uniquement — voir x-axis.ts) pour lever
 * l'ambiguïté entre formats de même forme visuelle (ex: hh:mn vs mn:sec,
 * ou l'ordre JJ/MM d'une date pour un lecteur habitué au format anglo-saxon
 * MM/DD). Non utilisée en mode chronomètre : chaque valeur y porte déjà
 * son unité en toutes lettres (ex. "62m03s"), donc pas d'ambiguïté.
 */
export function getCalendarFixedFormatNotation(format: FixedTimeDisplayFormat): string {
  switch (format) {
    case TimeDisplayFormatEnum.Full:
      return 'JJ.MM.AAAA hh:mn:sec:ms';
    case TimeDisplayFormatEnum.DateOnly:
      return 'JJ.MM.AAAA';
    case TimeDisplayFormatEnum.HourMinute:
      return 'hh:mn';
    case TimeDisplayFormatEnum.HourMinuteSecond:
      return 'hh:mn:sec';
    case TimeDisplayFormatEnum.MinuteSecond:
      return 'mn:sec';
    case TimeDisplayFormatEnum.Second:
      return 'sec';
    case TimeDisplayFormatEnum.MinuteSecondMs:
      return 'mn:sec:ms';
  }
}

/**
 * Résolution d'un format fixe : le pas de graduation ne descend pas dessous,
 * sinon des graduations voisines porteraient le même libellé.
 */
export function getFixedFormatResolutionMs(format: FixedTimeDisplayFormat): number {
  switch (format) {
    case TimeDisplayFormatEnum.DateOnly:
      return 24 * 60 * 60 * 1000;
    case TimeDisplayFormatEnum.HourMinute:
      return 60 * 1000;
    case TimeDisplayFormatEnum.HourMinuteSecond:
    case TimeDisplayFormatEnum.MinuteSecond:
    case TimeDisplayFormatEnum.Second:
      return 1000;
    case TimeDisplayFormatEnum.Full:
    case TimeDisplayFormatEnum.MinuteSecondMs:
      return 1;
  }
}

/**
 * Période d'un format fixe d'heure : au-delà, toutes les graduations
 * porteraient le même libellé (`00:00` tous les jours pour `hh:mn`). `null`
 * pour les formats qui portent la date.
 */
export function getFixedFormatPeriodMs(format: FixedTimeDisplayFormat): number | null {
  switch (format) {
    case TimeDisplayFormatEnum.HourMinute:
    case TimeDisplayFormatEnum.HourMinuteSecond:
      return 24 * 60 * 60 * 1000;
    case TimeDisplayFormatEnum.MinuteSecond:
    case TimeDisplayFormatEnum.MinuteSecondMs:
      return 60 * 60 * 1000;
    case TimeDisplayFormatEnum.Second:
      return 60 * 1000;
    case TimeDisplayFormatEnum.Full:
    case TimeDisplayFormatEnum.DateOnly:
      return null;
  }
}

/**
 * Formate une durée écoulée depuis t0 (mode chronomètre) selon une
 * granularité fixe choisie par l'utilisateur. N'est appelée que lorsque le
 * format n'est pas `Auto` (échelle adaptative : voir time-axis-scale.utils).
 *
 * Note : les formats "date" (Full, DateOnly) n'ont pas d'équivalent naturel
 * en mode chronomètre puisqu'il n'y a pas de date de calendrier, seulement
 * une durée écoulée depuis CHRONOMETER_T0 — Full retombe donc sur la durée
 * complète (jours/heures/min/sec/ms) et DateOnly sur le nombre de jours
 * écoulés. À valider avec Sylvain (voir spec).
 */
export function formatChronometerFixed(
  date: Date,
  t0: Date,
  format: FixedTimeDisplayFormat
): string {
  const ms = date.getTime() - t0.getTime();
  const parts = millisecondsToParts(ms);
  const totalHours = parts.days * 24 + parts.hours;
  const totalMinutes = totalHours * 60 + parts.minutes;
  const totalSeconds = totalMinutes * 60 + parts.seconds;

  switch (format) {
    case TimeDisplayFormatEnum.Full:
      return formatCompact(ms);
    case TimeDisplayFormatEnum.DateOnly:
      return `${parts.days}j`;
    case TimeDisplayFormatEnum.HourMinute:
      return `${totalHours}h${pad2(parts.minutes)}m`;
    case TimeDisplayFormatEnum.HourMinuteSecond:
      return `${totalHours}h${pad2(parts.minutes)}m${pad2(parts.seconds)}s`;
    case TimeDisplayFormatEnum.MinuteSecond:
      return `${totalMinutes}m${pad2(parts.seconds)}s`;
    case TimeDisplayFormatEnum.Second:
      return `${totalSeconds}s`;
    case TimeDisplayFormatEnum.MinuteSecondMs:
      return `${totalMinutes}m${pad2(parts.seconds)}s${String(parts.milliseconds).padStart(3, '0')}ms`;
  }
}

