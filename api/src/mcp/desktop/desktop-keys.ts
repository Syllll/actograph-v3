import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { EntityManager } from 'typeorm';
import { UserId } from '../contracts/context';
import { McpDesktopKey } from '../db/entities/mcp-desktop-key.entity';

const BEARER = /^Bearer (agk_[A-Za-z0-9_-]{43})$/i;

/** Un SHA-256 simple suffit : la clé est aléatoire sur 256 bits. */
export const hashKey = (key: string) =>
  createHash('sha256').update(key).digest('hex');

/** Une seule clé par utilisateur : en créer une révoque la précédente. */
export async function replaceDesktopKey(
  manager: EntityManager,
  userId: UserId,
  epoch: number,
): Promise<string> {
  const key = 'agk_' + randomBytes(32).toString('base64url');
  await manager.delete(McpDesktopKey, { userId });
  await manager.insert(McpDesktopKey, {
    userId,
    epoch,
    hash: hashKey(key),
    createdAt: Date.now(),
  });
  return key;
}

export async function findDesktopKey(
  manager: EntityManager,
  authorization: string | undefined,
): Promise<McpDesktopKey | null> {
  const key = BEARER.exec(authorization ?? '')?.[1];
  if (!key) return null;
  const hash = hashKey(key);
  const found = await manager
    .createQueryBuilder(McpDesktopKey, 'key')
    .where('key.hash = :hash', { hash })
    .getOne();
  return found && timingSafeEqual(Buffer.from(found.hash), Buffer.from(hash))
    ? found
    : null;
}

/**
 * Preuve que ce serveur connaît la clé, sans la montrer. Le port y figure pour
 * qu'un programme installé sur un autre port ne puisse pas faire passer pour
 * sienne une preuve obtenue du vrai serveur. Même calcul dans le pont.
 */
export const proofOf = (keyHash: string, nonce: string, port: number) =>
  createHmac('sha256', keyHash).update(`${nonce}:${port}`).digest('hex');
