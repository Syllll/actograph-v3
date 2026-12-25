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

/** Sans base de données : un programme sans la clé n'y prend jamais un tour. */
export function carriesKey(
  authorization: string | undefined,
  keyHash: string,
): boolean {
  const key = BEARER.exec(authorization ?? '')?.[1];
  return (
    !!key && timingSafeEqual(Buffer.from(hashKey(key)), Buffer.from(keyHash))
  );
}

/**
 * Preuve que ce serveur connaît la clé, sans la montrer. Le port y figure pour
 * qu'un programme installé sur un autre port ne puisse pas faire passer pour
 * sienne une preuve obtenue du vrai serveur. Même calcul dans le pont.
 *
 * L'empreinte seule ne suffit pas : `secret` est tiré à chaque ouverture et ne
 * vit que dans le fichier d'accès (0600). Une copie de la base, une sauvegarde
 * par exemple, ne permet donc pas de se faire passer pour ActoGraph.
 */
export function proofOf(
  keyHash: string,
  secret: string,
  nonce: string,
  port: number,
): string {
  const proofKey = createHmac('sha256', secret)
    .update(`actograph-mcp-proof:${keyHash}`)
    .digest();
  return createHmac('sha256', proofKey)
    .update(`${nonce}:${port}`)
    .digest('hex');
}
