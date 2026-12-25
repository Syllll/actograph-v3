import { getLocalTimeZone, hasOnlyAutomaticStart } from '@actograph/core';
import type { McpCallContext } from '../../contracts/tool';
import type { ChronicleView } from '../read/chronicle-view';
import { quote } from '../read/names';
import type { Clock } from '../read/times';
import type { Problems } from './problems';
import { canonicalTimeZone } from './time-zone';

/**
 * Heures de la chronique. Un fuseau envoyé sert à lire cet envoi ; il n'est
 * enregistré que dans une chronique encore vide, où il ne change l'heure
 * affichée d'aucun relevé.
 */
export function clockFor(
  { door }: McpCallContext,
  view: ChronicleView,
  sent: string | undefined,
  problems: Problems,
  warnings: string[],
): { clock: Clock | null; stored?: string; sentOnly?: boolean } {
  const { clock, chronicle } = view;
  if (clock.mode === 'chronometer') {
    if (sent !== undefined) {
      warnings.push(
        '"timeZone" was ignored: this chronicle uses elapsed times.',
      );
    }
    return { clock };
  }
  const asked = sent === undefined ? undefined : canonicalTimeZone(sent);
  if (sent !== undefined && !asked) {
    problems.add({
      field: 'timeZone',
      code: 'INVALID_TIME_ZONE',
      message: `timeZone: ${quote(
        sent,
      )} is not a time zone name. Send an IANA name such as "Europe/Paris", not an offset.`,
    });
    return { clock: null };
  }
  if (clock.timeZoneSource === 'stored') {
    if (asked && asked !== clock.timeZone) {
      problems.add({
        field: 'timeZone',
        code: 'TIME_ZONE_CONFLICT',
        message: `timeZone: this chronicle uses ${clock.timeZone}. Send its local times in that zone without "timeZone", or send instants with their offset.`,
      });
      return { clock: null };
    }
    return { clock };
  }
  if (!asked && door === 'web') {
    problems.add({
      field: 'timeZone',
      code: 'TIME_ZONE_REQUIRED',
      message:
        'timeZone: no time zone is stored in this chronicle. Send one, for example "Europe/Paris", after asking the user.',
    });
    return { clock: null };
  }
  const timeZone = asked ?? getLocalTimeZone();
  const { readings = [] } = chronicle;
  const empty = !readings.length || hasOnlyAutomaticStart(chronicle, readings);
  return empty
    ? {
        clock: { mode: 'calendar', timeZone, timeZoneSource: 'stored' },
        stored: timeZone,
      }
    : asked
    ? { clock: { ...clock, timeZone: asked }, sentOnly: true }
    : { clock };
}
