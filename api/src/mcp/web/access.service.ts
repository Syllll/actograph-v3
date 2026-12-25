import { Injectable } from '@nestjs/common';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import { EntityManager } from 'typeorm';
import { toUserId, UserId } from '../contracts/context';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import type { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { maxIdleMs, McpEntitlement } from '../settings/entitlement';
import { onlyRecognizedClients, webDoorConfig } from './config';

export type AccessRefusal =
  /** Rien ne ranimera cette autorisation. */
  | 'revoked'
  /** Compte désactivé ou effacé : l'autorisation est révoquée au passage. */
  | 'account-inactive'
  /** Serveur réglé sur les seules applications reconnues. */
  | 'client-refused'
  /** Reprend si le compte retrouve son droit… */
  | 'not-entitled'
  /** …ou se reconnecte à ActoGraph. */
  | 'idle';

/**
 * Décide, à partir de la base et de rien d'autre, si une autorisation donne
 * encore accès. Appelé à chaque demande : aucun résultat n'est gardé.
 */
@Injectable()
export class WebAccess {
  constructor(private readonly entitlement: McpEntitlement) {}

  async refusal(
    manager: EntityManager,
    grant: OAuthGrant | null,
  ): Promise<AccessRefusal | null> {
    if (
      !grant ||
      grant.revokedAt !== null ||
      grant.expiresAt <= Date.now() ||
      grant.resource !== webDoorConfig()?.resource
    ) {
      return 'revoked';
    }
    const userId = toUserId(grant.userId);
    const lastLoginAt = await lastLoginOfActiveUser(manager, userId);
    if (lastLoginAt === null) return 'account-inactive';
    const settings = await manager.findOneBy(McpSettings, { userId });
    if (settings?.enabled !== true || settings.epoch !== grant.epoch) {
      return 'revoked';
    }
    if (onlyRecognizedClients() && grant.clientOrigin !== 'recognized') {
      return 'client-refused';
    }
    if (Date.now() - lastLoginAt > maxIdleMs()) return 'idle';
    const { entitled } = await this.entitlement.check(manager, userId);
    return entitled ? null : 'not-entitled';
  }
}

/** Mêmes conditions que `findActiveWebSession`, sans la session. */
async function lastLoginOfActiveUser(
  manager: EntityManager,
  userId: UserId,
): Promise<number | null> {
  const row = await manager
    .createQueryBuilder()
    .select('w."lastLoginAt"', 'at')
    .from('web_identities', 'w')
    .innerJoin('users', 'u', 'u.id = w."userId"')
    .innerJoin('user-jwt', 'j', 'j.id = u."userJwtId"')
    .where('w."userId" = :userId', { userId })
    .andWhere('u."deletedAt" IS NULL')
    .andWhere('u.roles = :role', { role: UserRoleEnum.User })
    .andWhere('j."deletedAt" IS NULL')
    .andWhere('j.activated = :activated', { activated: true })
    .getRawOne<{ at: string | number }>();
  return row ? Number(row.at) : null;
}
