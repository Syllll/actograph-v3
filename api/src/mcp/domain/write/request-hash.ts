import { createHash } from 'node:crypto';

/** Même contenu, clés écrites dans un autre ordre : même texte JSON. */
export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, sortKeys(item)]),
  );
}

/** Ces arguments accompagnent un envoi sans changer ce qu'il demande. */
const ENVELOPE = new Set(['requestId', 'dryRun', 'confirmationTicket']);

/** Empreinte de ce que demande un envoi, pour reconnaître un nouvel essai. */
export function requestHash(input: object | undefined): string {
  const asked = Object.fromEntries(
    Object.entries(input ?? {}).filter(([key]) => !ENVELOPE.has(key)),
  );
  return createHash('sha256')
    .update(JSON.stringify(sortKeys(asked)))
    .digest('hex');
}
