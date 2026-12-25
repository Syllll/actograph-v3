import type { Door } from './context';
import { McpToolError } from './errors';

/**
 * Bureau et web peuvent être connectés à la même IA, et leurs bases comptent
 * toutes deux à partir de 1 : sans préfixe, « 12 » désignerait deux chroniques.
 */
const PREFIXES = { desktop: 'desk', web: 'web' } as const;
const DOOR_NAMES = {
  desktop: 'the ActoGraph desktop application',
  web: 'the ActoGraph website',
} as const;
// Au-delà, PostgreSQL refuserait la valeur avec une erreur interne.
const MAX_ID = 2_147_483_647;

type Kind = 'chronicle' | 'intervention';
const MARKERS: Record<Kind, string> = { chronicle: '', intervention: 'i' };

function format(kind: Kind, door: Door, id: number): string {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid id');
  return `${PREFIXES[door]}-${MARKERS[kind]}${id}`;
}

function parse(kind: Kind, door: Door, text: unknown): number {
  const match =
    typeof text === 'string'
      ? /^(desk|web)-(i?)([1-9]\d{0,9})$/.exec(text)
      : null;
  const id = Number(match?.[3]);
  if (!match || match[2] !== MARKERS[kind] || id > MAX_ID) {
    const example = `${PREFIXES[door]}-${MARKERS[kind]}12`;
    throw new McpToolError(
      'INVALID_ID',
      `This is not a valid ${kind} id. Send it exactly as ActoGraph returned it, for example "${example}".`,
    );
  }
  if (match[1] !== PREFIXES[door]) {
    const other = door === 'desktop' ? 'web' : 'desktop';
    throw new McpToolError(
      'WRONG_DOOR',
      `This ${kind} id belongs to the other ActoGraph connection (${DOOR_NAMES[other]}). You are connected to ${DOOR_NAMES[door]}, whose ids start with "${PREFIXES[door]}-". Use the other connection for this id, or list the chronicles available here.`,
    );
  }
  return id;
}

export const formatChronicleId = (door: Door, id: number): string =>
  format('chronicle', door, id);
export const parseChronicleId = (door: Door, text: unknown): number =>
  parse('chronicle', door, text);
export const formatInterventionId = (door: Door, id: number): string =>
  format('intervention', door, id);
export const parseInterventionId = (door: Door, text: unknown): number =>
  parse('intervention', door, text);
