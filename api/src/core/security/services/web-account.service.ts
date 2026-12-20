import { Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { randomBytes, randomUUID } from 'crypto';
import { UserJwt } from '@auth-jwt/entities/user-jwt.entity';
import { User } from '@users/entities/user.entity';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import { withObservationWriteTransaction } from '@core/observations/services/observation-write-lock';
import {
  createWebIdentity,
  deleteExpiredWebSessions,
  deleteWebAccountData,
  findActiveWebSession,
  findInactiveWebAccounts,
  findSiteId,
  findWebAccountJwtId,
  findWebUserId,
  isWebAccountInactive,
  lockSiteIdentity,
  lockWebPurge,
  PURGE_BATCH_SIZE,
  recordWebLogin,
} from '../repositories/web-account.repository';

export interface SiteUser {
  id: number;
  firstname: string | null;
  lastname: string | null;
}

const DAY = 86_400_000;

@Injectable()
export class WebAccountService {
  constructor(private readonly db: DataSource) {}

  write<T>(operation: (manager: EntityManager) => Promise<T>): Promise<T> {
    if (this.db.options.type === 'postgres') {
      // Relire les données validées après l'attente du verrou d'identité.
      return this.db.transaction('READ COMMITTED', operation);
    }
    // Partager la file de la connexion SQLite avec les écritures métier.
    return withObservationWriteTransaction(this.db, [], operation);
  }

  async signIn(
    manager: EntityManager,
    site: SiteUser,
    now: number,
  ): Promise<number> {
    const userId = await findWebUserId(manager, site.id);
    const profile = { firstname: site.firstname, lastname: site.lastname };
    if (userId !== undefined) {
      await manager.update(User, userId, profile);
      await recordWebLogin(manager, userId, now);
      return userId;
    }

    // Aucun rapprochement sur le nom de connexion. Le marqueur ! ne peut
    // correspondre à un hash bcrypt, même en rouvrant la base en local.
    const userJwt = await manager.save(UserJwt, {
      username: 'web-' + randomUUID(),
      activated: true,
      password: '!' + randomBytes(32).toString('hex'),
    });
    const user = await manager.save(User, {
      ...profile,
      roles: [UserRoleEnum.User],
      userJwt,
    });
    await createWebIdentity(manager, user.id, site.id, now);
    return user.id;
  }

  async current(id: number, professionalUntil?: number | null) {
    const profile = await this.db.manager.findOne(User, {
      where: { id },
      relations: { userJwt: true },
    });
    if (!profile) throw new UnauthorizedException();
    const { firstname, lastname, fullname, roles, preferDarkTheme, userJwt } =
      profile;
    return {
      id,
      firstname,
      lastname,
      fullname,
      roles,
      preferDarkTheme,
      isAdmin: false,
      // Relative to server time, independent of the workstation clock.
      webProfessionalMs:
        professionalUntil === undefined
          ? null
          : Math.max(0, (professionalUntil ?? 0) - Date.now()),
      resetPasswordOngoing: false,
      userJwt: {
        id: userJwt.id,
        username: userJwt.username,
        activated: userJwt.activated,
      },
    };
  }

  async deleteCurrent(userId: number, sid: string): Promise<void> {
    await this.write(async (manager) => {
      const siteId = await findSiteId(manager, userId);
      if (siteId === undefined) throw new UnauthorizedException();
      await lockSiteIdentity(manager, siteId);
      if (!(await findActiveWebSession(manager, userId, sid, Date.now()))) {
        throw new UnauthorizedException();
      }
      await this.erase(manager, userId);
    });
  }

  async purge(
    retentionDays: number | undefined,
    now = Date.now(),
  ): Promise<number> {
    const cutoff =
      retentionDays && retentionDays > 0 && Number.isSafeInteger(retentionDays)
        ? now - retentionDays * DAY
        : undefined;
    let erased = 0;
    if (cutoff !== undefined && Number.isSafeInteger(cutoff)) {
      // Un verrou d’identité par compte jusqu'au COMMIT. Borner la durée et
      // le nombre de verrous, même après une longue période sans purge.
      let hasMore = true;
      while (hasMore) {
        const batch = await this.write(async (manager) => {
          await lockWebPurge(manager);
          const candidates = await findInactiveWebAccounts(manager, cutoff);
          let removed = 0;
          for (const { userId, siteId } of candidates) {
            await lockSiteIdentity(manager, siteId);
            if (await isWebAccountInactive(manager, userId, cutoff)) {
              await this.erase(manager, userId);
              removed++;
            }
          }
          return { removed, hasMore: candidates.length === PURGE_BATCH_SIZE };
        });
        erased += batch.removed;
        hasMore = batch.hasMore;
      }
    }
    // Sans durée validée, seule l’expiration des sessions est active.
    await this.write((manager) => deleteExpiredWebSessions(manager, now));
    return erased;
  }

  private async erase(manager: EntityManager, userId: number): Promise<void> {
    const userJwtId = await findWebAccountJwtId(manager, userId);
    if (userJwtId === undefined) throw new UnauthorizedException();
    await deleteWebAccountData(manager, userId);
    // Les deux tables web ont des clés étrangères ON DELETE CASCADE.
    await manager.delete(User, userId);
    await manager.delete(UserJwt, userJwtId);
  }
}
