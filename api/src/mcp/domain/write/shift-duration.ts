/** Durée signée envoyée par l'IA pour décaler des relevés. */
import { EXCHANGE_CHRONOMETER_ZERO_MS, shiftCivilDays } from '@actograph/core';
import { McpToolError } from '../../contracts/errors';
import { quote } from '../read/names';
import type { Clock } from '../read/times';
import { DAY, HOUR, MINUTE } from './limits';

const CLOCK = /^([+-])(\d{1,7}):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?$/;
const AMOUNT = /^([+-])(\d{1,12})(?:[.,](\d{1,3}))?\s*(ms|s|min|m|h|d)$/i;
const UNITS: Record<string, number> = {
  ms: 1,
  s: 1_000,
  min: MINUTE,
  m: MINUTE,
  h: HOUR,
};

/** Temps réel écoulé, ou jours de calendrier qui gardent l'heure de la montre. */
export type Shift = { ms: number } | { days: number };

export function parseShift(value: string, field: string): Shift {
  const text = value.trim().replace(/^\u2212/, '-');
  const clock = CLOCK.exec(text);
  const amount = AMOUNT.exec(text);
  const sign = text.startsWith('-') ? -1 : 1;
  let shift: Shift | undefined;
  if (clock) {
    const [, , hours, minutes, seconds, rest = ''] = clock;
    shift = {
      ms:
        sign *
        (Number(hours) * HOUR +
          Number(minutes) * MINUTE +
          Number(seconds) * 1_000 +
          Number(rest.padEnd(3, '0'))),
    };
  } else if (amount) {
    const [, , whole, rest = '', unit] = amount;
    const size = Number(`${whole}.${rest || 0}`);
    if (unit.toLowerCase() !== 'd') {
      shift = { ms: sign * Math.round(size * UNITS[unit.toLowerCase()]) };
    } else if (Number.isInteger(size)) {
      shift = { days: sign * size };
    }
  }
  if (!shift || Object.values(shift)[0] === 0) {
    throw new McpToolError(
      'INVALID_DURATION',
      `${field}: ${quote(
        value,
      )} is not a shift. Send a sign and a duration, such as "+90s", "+2min", "-00:02:00", "+1h" or "+1d", with one unit among ms, s, min, h and d; for 1 h 30 send "+01:30:00" ("+" is later, "-" is earlier; whole days keep the clock time).`,
      { field },
    );
  }
  return shift;
}

/**
 * Un jour de calendrier dure 23 ou 25 heures les nuits de changement d'heure.
 * Le chercher coûte des dizaines d'appels à `Intl` : il est retenu pour chaque
 * heure pleine où il ne change pas.
 */
export function shifter(shift: Shift, clock: Clock): (ms: number) => number {
  if ('ms' in shift) return (ms) => ms + shift.ms;
  if (clock.mode === 'chronometer') return (ms) => ms + shift.days * DAY;
  const { timeZone } = clock;
  const move = (ms: number) => shiftCivilDays(ms, shift.days, timeZone);
  const deltas = new Map<number, number | null>();
  return (ms) => {
    const start = Math.floor(ms / HOUR) * HOUR;
    let delta = deltas.get(start);
    if (delta === undefined) {
      const first = move(start) - start;
      const last = start + HOUR - 1;
      delta = move(last) - last === first ? first : null;
      deltas.set(start, delta);
    }
    return delta === null ? move(ms) : ms + delta;
  };
}

/** Un instant que l'application sait enregistrer et montrer. */
export function isStorable(ms: number, clock: Clock): boolean {
  if (clock.mode === 'chronometer') return ms >= EXCHANGE_CHRONOMETER_ZERO_MS;
  const year = new Date(ms).getUTCFullYear();
  return year >= 1 && year <= 9998;
}
