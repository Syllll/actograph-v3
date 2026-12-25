import { getLocalTimeZone, getObservationTimeZone } from '@actograph/core';
import type { Door } from '../../contracts/context';
import { quote } from '../read/names';
import type { Problems } from './problems';

/** Fuseau IANA sous sa forme officielle, ou `undefined`. */
export function canonicalTimeZone(text: string): string | undefined {
  // Un décalage fixe (« +01:00 ») serait accepté par `Intl`, et faux la moitié
  // de l'année.
  return /^[A-Za-z]/.test(text.trim())
    ? getObservationTimeZone({ timeZone: text.trim() })
    : undefined;
}

/**
 * Fuseau d'une chronique à créer. Sans fuseau envoyé, celui du poste sur le
 * bureau ; sur le web, celui du serveur serait faux sans que rien ne le montre.
 */
export function requestedTimeZone(
  door: Door,
  mode: 'calendar' | 'chronometer',
  sent: string | undefined,
  problems: Problems,
): { timeZone: string; assumed: boolean } | null {
  if (sent !== undefined) {
    const timeZone = canonicalTimeZone(sent);
    if (timeZone) return { timeZone, assumed: false };
    problems.add({
      field: 'timeZone',
      code: 'INVALID_TIME_ZONE',
      message: `timeZone: ${quote(
        sent,
      )} is not a time zone name. Send an IANA name such as "Europe/Paris" or "America/Montreal", not an offset.`,
    });
    return null;
  }
  if (mode === 'chronometer') return null;
  if (door === 'desktop') {
    return { timeZone: getLocalTimeZone(), assumed: true };
  }
  problems.add({
    field: 'timeZone',
    code: 'TIME_ZONE_REQUIRED',
    message:
      'timeZone: local times need a time zone, for example "Europe/Paris". Use the city of the observation if it is known, otherwise ask the user.',
  });
  return null;
}
