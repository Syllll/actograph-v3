import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import axios from 'axios';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import {
  deleteWebSession,
  findActiveWebSession,
  findSessionSiteId,
  lockSiteIdentity,
  replaceWebSession,
} from '../repositories/web-account.repository';
import { WebAccountService, SiteUser } from './web-account.service';
import { MinuteLimit } from '../../../web-http';

interface WebSessionIdentity {
  id: number;
  sid: string;
  // Absolute deadline in ms. Null means student, absent means not verified.
  professionalUntil?: number | null;
}

export interface WebClaims extends WebSessionIdentity {
  exp: number;
}

export interface WebUser extends WebSessionIdentity {
  roles: UserRoleEnum[];
  /** Connexion au site qui a ouvert la session ; un renouvellement ne la change pas. */
  signedInAt: number;
}

interface SiteUserResponse {
  id?: unknown;
  enabled?: unknown;
  firstname?: unknown;
  lastname?: unknown;
}

const SESSION_LIFETIME = 86_400_000;
const SESSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const WEB_AUDIENCE = 'actograph-web';

function siteName(value: unknown): string | null {
  return typeof value === 'string' && !value.includes('@')
    ? value.replace(/\0/g, '').trim().slice(0, 200) || null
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
      const { status, data } = await axios.get<SiteUserResponse | null>(
        base + '/users/current',
        {
          headers: { Authorization: 'Bearer ' + siteToken },
          timeout: 10_000,
          maxRedirects: 0,
          maxContentLength: 128 * 1024,
          proxy: false,
        },
      );
      if (
        status === 200 &&
        typeof data?.id === 'number' &&
        Number.isSafeInteger(data.id) &&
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

  private async checkLicense(siteToken: string, userId: number) {
    const base = process.env.ACTOGRAPH_SITE_API_URL?.replace(/\/+$/, '');
    try {
      const { status, data } = await axios.get<{
        userId: number;
        professionalUntil: number | null;
      }>(base + '/licenses/web-access', {
        headers: { Authorization: 'Bearer ' + siteToken },
        timeout: 5000,
        maxRedirects: 0,
        maxContentLength: 4096,
        proxy: false,
      });
      if (status !== 200 || data?.userId !== userId) return undefined;
      const until = data.professionalUntil;
      if (until === null) return null;
      if (Number.isSafeInteger(until) && until > 0) {
        return Math.min(until, Date.now() + SESSION_LIFETIME);
      }
    } catch {
      // Preserve access to existing work without granting professional rights.
      // Axios errors contain the site bearer token and must never be logged.
    }
    return undefined;
  }

  async exchange(siteToken: string) {
    const site = await this.verifySiteToken(siteToken);
    this.logins.check(site.id);
    const professionalUntil = await this.checkLicense(siteToken, site.id);
    return this.accounts.write(async (manager) => {
      await lockSiteIdentity(manager, site.id);
      const now = Date.now();
      const id = await this.accounts.signIn(manager, site, now);
      const sid = randomUUID();
      const expiresAt = now + SESSION_LIFETIME;
      // Un seul poste actif. La nouvelle connexion révoque le poste précédent,
      // le renouvellement depuis un onglet conserve le même identifiant.
      await replaceWebSession(manager, sid, id, expiresAt);
      return this.issue({ id, sid, professionalUntil }, expiresAt);
    });
  }

  private issue(
    { id, sid, professionalUntil }: WebSessionIdentity,
    expiresAt: number,
  ) {
    const exp = Math.min(
      Math.floor(expiresAt / 1000),
      Math.floor(Date.now() / 1000) + 3600,
    );
    if (exp * 1000 <= Date.now()) throw new UnauthorizedException();
    return {
      token: this.jwt.sign(
        { id, sid, exp, professionalUntil },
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
    const expiresAt = await this.activeSession(claims);
    this.refreshes.check(claims.id);
    return this.issue(claims, expiresAt);
  }

  private async activeSession(claims: WebClaims): Promise<number> {
    const now = Date.now();
    if (
      !claims ||
      !Number.isSafeInteger(claims.id) ||
      claims.id <= 0 ||
      typeof claims.sid !== 'string' ||
      !SESSION_ID.test(claims.sid) ||
      !Number.isSafeInteger(claims.exp) ||
      claims.exp <= Math.floor(now / 1000)
    ) {
      throw new UnauthorizedException();
    }
    const expiresAt = await findActiveWebSession(
      this.db.manager,
      claims.id,
      claims.sid,
      now,
    );
    if (expiresAt === undefined) throw new UnauthorizedException();
    return expiresAt;
  }

  async authenticate(claims: WebClaims, revoking = false): Promise<WebUser> {
    const expiresAt = await this.activeSession(claims);
    const { id, sid } = claims;
    // La déconnexion reste possible à quota épuisé, sous la limite IP globale.
    if (!revoking) this.requests.check(id);
    return {
      id,
      sid,
      professionalUntil: claims.professionalUntil,
      signedInAt: expiresAt - SESSION_LIFETIME,
      roles: [UserRoleEnum.User],
    };
  }

  async revoke(sid: string): Promise<void> {
    await this.accounts.write(async (manager) => {
      const siteId = await findSessionSiteId(manager, sid);
      if (siteId === undefined) return;
      await lockSiteIdentity(manager, siteId);
      await deleteWebSession(manager, sid);
    });
  }
}
