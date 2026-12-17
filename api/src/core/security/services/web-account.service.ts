import { Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { randomBytes, randomUUID } from 'crypto';
import { UserJwt } from '@auth-jwt/entities/user-jwt.entity';
import { User } from '@users/entities/user.entity';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import { withObservationWriteTransaction } from '@core/observations/services/observation-write-lock';

export interface SiteUser {
  id: number;
  firstname: string | null;
  lastname: string | null;
}

const DAY = 86_400_000;

@Injectable()
export class WebAccountService {
  constructor(private readonly db: DataSource) {}

  // Une seule connexion SQLite pour les écritures métier et les sessions.
  write<T>(operation: (manager: EntityManager) => Promise<T>): Promise<T> {
    return withObservationWriteTransaction(this.db, [], operation);
  }

  async signIn(
    manager: EntityManager,
    site: SiteUser,
    now: number,
  ): Promise<number> {
    const [existing] = await manager.query(
      'SELECT userId FROM web_identities WHERE siteId = ?',
      [site.id],
    );
    const profile = { firstname: site.firstname, lastname: site.lastname };
    if (existing) {
      await manager.update(User, existing.userId, profile);
      await manager.query(
        'UPDATE web_identities SET lastLoginAt = ? WHERE userId = ?',
        [now, existing.userId],
      );
      return existing.userId;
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
    await manager.query(
      'INSERT INTO web_identities(userId, siteId, lastLoginAt) VALUES (?, ?, ?)',
      [user.id, site.id, now],
    );
    return user.id;
  }

  async current(id: number) {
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
      resetPasswordOngoing: false,
      userJwt: {
        id: userJwt.id,
        username: userJwt.username,
        activated: userJwt.activated,
      },
    };
  }

  async deleteCurrent(userId: number): Promise<void> {
    await this.write((manager) => this.erase(manager, userId));
  }

  async purge(
    retentionDays: number | undefined,
    now = Date.now(),
  ): Promise<number> {
    return this.write(async (manager) => {
      await manager.query('DELETE FROM web_sessions WHERE expiresAt <= ?', [
        now,
      ]);
      // Sans durée validée, seule l'expiration des sessions est active.
      if (
        !Number.isSafeInteger(retentionDays) ||
        !retentionDays ||
        retentionDays < 1
      )
        return 0;
      const inactive: { userId: number }[] = await manager.query(
        'SELECT userId FROM web_identities WHERE lastLoginAt <= ?',
        [now - retentionDays * DAY],
      );
      for (const { userId } of inactive) await this.erase(manager, userId);
      return inactive.length;
    });
  }

  private async erase(manager: EntityManager, userId: number): Promise<void> {
    const [account] = await manager.query(
      'SELECT u.userJwtId FROM users u JOIN web_identities w ON w.userId = u.id WHERE u.id = ?',
      [userId],
    );
    if (!account) throw new UnauthorizedException();

    // Les anciennes migrations utilisent NO ACTION. Inclure les suppressions
    // logiques et les protocoles rattachés uniquement via une chronique.
    for (const table of ['readings', 'activity-graphs', 'protocols']) {
      await manager.query(
        `DELETE FROM "${table}" WHERE observationId IN (SELECT id FROM observations WHERE userId = ?)`,
        [userId],
      );
    }
    await manager.query('DELETE FROM protocols WHERE userId = ?', [userId]);
    await manager.query('DELETE FROM observations WHERE userId = ?', [userId]);
    await manager.query('DELETE FROM licenses WHERE userId = ?', [userId]);
    // Les deux tables web ont des clés étrangères ON DELETE CASCADE.
    await manager.delete(User, userId);
    await manager.delete(UserJwt, account.userJwtId);
  }
}
