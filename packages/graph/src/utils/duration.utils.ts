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

/**
 * Choisit le format d'affichage approprié pour un label d'axe X
 * basé sur la durée totale de l'observation.
 *
 * @param date - La date à formater
 * @param totalDurationMs - Durée totale de l'observation en millisecondes
 * @returns Le label formaté
 */
export function formatAxisLabel(date: Date, totalDurationMs: number, timeZone?: string): string {
  const parts = getCalendarDateParts(date, timeZone);
  const dd = pad2(parts.day);
  const MM = pad2(parts.month);
  const yyyy = String(parts.year);
  const HH = pad2(parts.hour);
  const mm = pad2(parts.minute);
  const ss = pad2(parts.second);
  const SSS = String(parts.millisecond).padStart(3, '0');

  if (totalDurationMs >= 7 * 24 * 60 * 60 * 1000) {
    // >= 7 jours : date+heure complète (lisible grâce aux labels diagonaux).
    return `${dd}/${MM}/${yyyy} ${HH}:${mm}`;
  } else if (totalDurationMs >= 24 * 60 * 60 * 1000) {
    // >= 24h : JJ/MM HH:mm:ss
    return `${dd}/${MM} ${HH}:${mm}:${ss}`;
  } else if (totalDurationMs >= 60 * 60 * 1000) {
    // >= 1h : JJ/MM HH:mm:ss (évite l'ambiguïté entre jours)
    return `${dd}/${MM} ${HH}:${mm}:${ss}`;
  } else if (totalDurationMs >= 60 * 1000) {
    // >= 1min : HH:mm:ss.SSS
    return `${HH}:${mm}:${ss}.${SSS}`;
  } else {
    // < 1min : HH:mm:ss.SSS
    return `${HH}:${mm}:${ss}.${SSS}`;
  }
}

/** Keep the historical locale-based hover label, with an optional origin zone. */
export function formatCalendarAutoHover(date: Date, timeZone?: string): string {
  const validTimeZone = timeZone && isValidTimeZone(timeZone) ? timeZone : undefined;
  return date
    .toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
      ...(validTimeZone ? { timeZone: validTimeZone } : {}),
    })
    .replace(/\//g, '-');
}

/**
 * Format adaptatif pour le mode chronomètre
 */
export function formatChronoAxisLabel(
  date: Date,
  t0: Date,
  totalDurationMs: number
): string {
  const ms = date.getTime() - t0.getTime();
  const parts = millisecondsToParts(ms);

  if (totalDurationMs >= 24 * 60 * 60 * 1000) {
    // >= 24h : Xj Yh Zm
    const components: string[] = [];
    if (parts.days > 0) components.push(`${parts.days}j`);
    components.push(`${parts.hours}h`);
    components.push(`${String(parts.minutes).padStart(2, '0')}m`);
    return components.join(' ');
  } else if (totalDurationMs >= 60 * 60 * 1000) {
    // >= 1h : Yh Zm Ws
    return `${parts.hours}h ${String(parts.minutes).padStart(2, '0')}m ${String(parts.seconds).padStart(2, '0')}s`;
  } else if (totalDurationMs >= 60 * 1000) {
    // >= 1min : Zm Ws
    const totalMinutes = parts.days * 24 * 60 + parts.hours * 60 + parts.minutes;
    return `${totalMinutes}m ${String(parts.seconds).padStart(2, '0')}s`;
  } else {
    // < 1min : Ws Vms
    return `${parts.seconds}s ${String(parts.milliseconds).padStart(3, '0')}ms`;
  }
}

/** Toutes les valeurs de TimeDisplayFormatEnum sauf Auto (qui garde le comportement adaptatif ci-dessus). */
export type FixedTimeDisplayFormat = Exclude<TimeDisplayFormatEnum, TimeDisplayFormatEnum.Auto>;

/**
 * Formate une date absolue (mode calendrier) selon une granularité fixe
 * choisie par l'utilisateur (réglage "Format d'affichage du temps" du
 * graphe). N'est appelée que lorsque le format n'est pas `Auto` : le
 * comportement adaptatif historique (formatAxisLabel) reste inchangé.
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
 * Formate une durée écoulée depuis t0 (mode chronomètre) selon une
 * granularité fixe choisie par l'utilisateur. N'est appelée que lorsque le
 * format n'est pas `Auto` : le comportement adaptatif historique
 * (formatChronoAxisLabel) reste inchangé.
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

