import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

export const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

/** Une clé par usage : un jeton d'une sorte ne peut pas passer pour l'autre. */
export type SealKind = 'request' | 'client';

function keyOf(kind: SealKind): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('Missing JWT_SECRET');
  return Buffer.from(
    hkdfSync('sha256', secret, '', `actograph/mcp-web/${kind}/v1`, 32),
  );
}

const mac = (kind: SealKind, body: string) =>
  createHmac('sha256', keyOf(kind)).update(body).digest();

const PREFIXES = { request: 'agw_rq1', client: 'agw_cl1' } as const;

/**
 * Valeur signée, que le navigateur ou l'application garde à notre place. Elle
 * est lisible par qui la détient : n'y mettre aucun secret.
 */
export function seal(kind: SealKind, value: object): string {
  const body = `${PREFIXES[kind]}.${Buffer.from(JSON.stringify(value)).toString(
    'base64url',
  )}`;
  return `${body}.${mac(kind, body).toString('base64url')}`;
}

/** `undefined` si la valeur n'a pas été signée ici, pour cet usage. */
export function unseal<T>(kind: SealKind, sealed: string): T | undefined {
  const match = /^((agw_[a-z0-9]+)\.([\w-]+))\.([\w-]{43})$/.exec(sealed);
  if (!match || match[2] !== PREFIXES[kind]) return undefined;
  const given = Buffer.from(match[4], 'base64url');
  // Le dernier caractère de base64url a des bits libres : une seule écriture
  // est admise, sinon la même demande aurait plusieurs empreintes.
  if (given.toString('base64url') !== match[4]) return undefined;
  if (!timingSafeEqual(given, mac(kind, match[1]))) return undefined;
  return JSON.parse(Buffer.from(match[3], 'base64url').toString()) as T;
}
