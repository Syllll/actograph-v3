import { isExchangeCalendarTime } from '@actograph/core';
import { McpToolError } from '../../contracts/errors';
import { quote } from '../read/names';
import { Clock, parseTime } from '../read/times';

const LOCAL = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(:\d{2}(?:\.\d{1,3})?)?$/;
const UNITS = /^(\d+(?:[.,]\d{1,3})?)\s*(ms|s)$/i;

/** Lit une heure envoyée par l'IA et rend un instant en millisecondes. */
export type InstantReader = (value: string, field: string) => number;

/**
 * `parseTime`, pour des milliers de relevés. Chercher un décalage horaire coûte
 * des dizaines d'appels à `Intl` : il est retenu pour chaque heure pleine où il
 * ne change pas. Les heures de changement passent toujours par `parseTime`.
 */
export function instantReader(clock: Clock): InstantReader {
  if (clock.mode === 'chronometer') {
    return (value, field) =>
      parseTime(withoutUnit(value, field), clock, field).getTime();
  }
  const offsets = new Map<string, number | null>();
  const offsetOf = (day: string, hour: string): number | null => {
    const key = `${day} ${hour}`;
    let offset = offsets.get(key);
    if (offset === undefined) {
      offset = steadyOffset(key, clock);
      offsets.set(key, offset);
    }
    return offset;
  };
  return (value, field) => {
    const match = LOCAL.exec(value.trim());
    if (match) {
      const [, day, hour, minute, second = ':00'] = match;
      const wall = `${day}T${hour}:${minute}${second}Z`;
      const offset = isExchangeCalendarTime(wall) ? offsetOf(day, hour) : null;
      if (offset !== null) return Date.parse(wall) - offset;
    }
    return parseTime(value, clock, field).getTime();
  };
}

/** Décalage valable pendant toute cette heure, ou null s'il y change. */
function steadyOffset(hour: string, clock: Clock): number | null {
  try {
    const [first, last] = ['00:00.000', '59:59.999'].map((rest) => {
      const text = `${hour}:${rest}`;
      return (
        Date.parse(`${text.replace(' ', 'T')}Z`) -
        parseTime(text, clock, '').getTime()
      );
    });
    return first === last ? first : null;
  } catch (error) {
    if (error instanceof McpToolError) return null;
    throw error;
  }
}

/**
 * Une durée s'écrit `HH:MM:SS`, ou un nombre suivi de son unité. Un nombre seul
 * est refusé : lu dans la mauvaise unité, il serait faux d'un facteur mille
 * sans que rien ne le montre.
 */
function withoutUnit(value: string, field: string): string | number {
  const text = value.trim();
  const match = UNITS.exec(text);
  if (match) {
    const amount = Number(match[1].replace(',', '.'));
    return Math.round(match[2].toLowerCase() === 's' ? amount * 1000 : amount);
  }
  if (/^\d+(?:[.,]\d+)?$/.test(text)) {
    throw new McpToolError(
      'INVALID_TIME',
      `${field}: ${quote(
        text,
      )} has no unit. This chronicle uses elapsed times: send "00:01:30", "90s" or "90000ms".`,
      { field },
    );
  }
  return text;
}
