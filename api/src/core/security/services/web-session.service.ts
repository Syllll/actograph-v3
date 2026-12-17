import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import axios from 'axios';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import { WebAccountService, SiteUser } from './web-account.service';
import { MinuteLimit } from '../../../web-http';

export interface WebClaims {
  id: number;
  sid: string;
}

export interface WebUser extends WebClaims {
  roles: UserRoleEnum[];
}

const SESSION_LIFETIME = 86_400_000;
export const WEB_AUDIENCE = 'actograph-web';

function siteName(value: unknown): string | null {
  return typeof value === 'string' && !value.includes('@')
    ? value.trim().slice(0, 200) || null
    : null;
}

@Injectable()
export class WebSessionService {
  private readonly requests = new MinuteLimit(300);
  private readonly refreshes = new MinuteLimit(30);
  private readonly logins = new MinuteLimit(10);

  constructor(
    private readonly jwt: JwtService,
    private readonly db: DataSource,
    private readonly accounts: WebAccountService,
  ) {}

  private async verifySiteToken(siteToken: string): Promise<SiteUser> {
    const base = process.env.ACTOGRAPH_SITE_API_URL?.replace(/\/+$/, '');
    if (!base) throw new UnauthorizedException();
    try {
      const { status, data } = await axios.get(base + '/users/current', {
        headers: { Authorization: 'Bearer ' + siteToken },
        timeout: 10_000,
        maxRedirects: 0,
        maxContentLength: 128 * 1024,
        proxy: false,
      });
      if (
        status === 200 &&
        Number.isSafeInteger(data?.id) &&
        data.id > 0 &&
        data.enabled !== false
      ) {
        return {
          id: data.id,
          firstname: siteName(data.firstname),
          lastname: siteName(data.lastname),
        };
      }
    } catch {
      // Ne pas propager l'erreur Axios, qui contient l'en-tête Authorization.
    }
    throw new UnauthorizedException();
  }

  async exchange(siteToken: string) {
    const site = await this.verifySiteToken(siteToken);
    this.logins.check(site.id);
    return this.accounts.write(async (manager) => {
      const now = Date.now();
      const id = await this.accounts.signIn(manager, site, now);
      const sid = randomUUID();
      const expiresAt = now + SESSION_LIFETIME;
      // Un seul poste actif. La nouvelle connexion révoque le poste précédent,
      // le renouvellement depuis un onglet conserve le même identifiant.
      await manager.query(
        `INSERT INTO web_sessions (sid, userId, expiresAt) VALUES (?, ?, ?)
         ON CONFLICT(userId) DO UPDATE SET sid = excluded.sid, expiresAt = excluded.expiresAt`,
        [sid, id, expiresAt],
      );
      return this.issue({ id, sid }, expiresAt);
    });
  }

  private issue({ id, sid }: WebClaims, expiresAt: number) {
    const exp = Math.min(
      Math.floor(expiresAt / 1000),
      Math.floor(Date.now() / 1000) + 3600,
    );
    if (exp * 1000 <= Date.now()) throw new UnauthorizedException();
    return {
      token: this.jwt.sign(
        { id, sid, exp },
        { algorithm: 'HS256', audience: WEB_AUDIENCE },
      ),
    };
  }

  async refresh(token: string) {
    let claims: WebClaims;
    try {
      claims = this.jwt.verify<WebClaims>(token, {
        algorithms: ['HS256'],
        audience: WEB_AUDIENCE,
      });
    } catch {
      throw new UnauthorizedException();
    }
    const session = await this.activeSession(claims);
    this.refreshes.check(claims.id);
    return this.issue(claims, session.expiresAt);
  }

  private async activeSession({
    id,
    sid,
  }: WebClaims): Promise<{ expiresAt: number }> {
    if (!Number.isSafeInteger(id) || typeof sid !== 'string')
      throw new UnauthorizedException();
    const [active] = await this.db.query(
      `SELECT s.expiresAt FROM web_sessions s
       JOIN users u ON u.id = s.userId
       JOIN "user-jwt" j ON j.id = u.userJwtId
       WHERE s.sid = ? AND s.userId = ? AND s.expiresAt > ?
       AND u.deletedAt IS NULL AND u.roles = ?
       AND j.deletedAt IS NULL AND j.activated = 1`,
      [sid, id, Date.now(), UserRoleEnum.User],
    );
    if (!active) throw new UnauthorizedException();
    return active;
  }

  async authenticate(claims: WebClaims, revoking = false): Promise<WebUser> {
    await this.activeSession(claims);
    const { id, sid } = claims;
    // La déconnexion reste possible à quota épuisé, sous la limite IP globale.
    if (!revoking) this.requests.check(id);
    return { id, sid, roles: [UserRoleEnum.User] };
  }

  async revoke(sid: string): Promise<void> {
    await this.accounts.write(async (manager) => {
      await manager.query('DELETE FROM web_sessions WHERE sid = ?', [sid]);
    });
  }
}
