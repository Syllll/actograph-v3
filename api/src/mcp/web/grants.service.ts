import { lockObservationOwner } from '@core/observations/services/observation-quota';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { EntityManager, In, IsNull, LessThanOrEqual, Like } from 'typeorm';
import { toUserId, UserId } from '../contracts/context';
import type {
  McpWebClientOrigin,
  McpWebConnectionView,
} from '../contracts/web-api';
import { McpFile } from '../db/entities/mcp-file.entity';
import { activationOf } from '../db/activation';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { OAuthToken } from '../db/entities/oauth-token.entity';
import { GrantContext, McpDb } from '../db/mcp-db';
import { WebVisit } from '../settings/settings.service';
import { AccessRefusal, WebAccess } from './access.service';
import { describeApplication, contextName } from './application-view';
import { SCOPE, webDoorConfig } from './config';
import { RateLimit } from './limits';
import { OAuthError } from './oauth-error';
import { sha256 } from './seal';

const SECOND = 1000;
const CODE_LIFETIME = 60 * SECOND;
const ACCESS_LIFETIME = 3600 * SECOND;
const GRANT_LIFETIME = 30 * 86_400 * SECOND;
/** Plusieurs processus d'un même client, ou une réponse perdue en route. */
const REUSE_GRACE = 60 * SECOND;
/** Jetons différents rendus à qui présente le même dans ce délai. */
const MAX_CHILDREN = 8;
const LAST_USED_PRECISION = 60 * SECOND;

export const ACCESS_PREFIX = 'agw_at_';
const REFRESH_PREFIX = 'agw_rt_';
const CODE_PREFIX = 'agw_ac_';

/**
 * `kind` porte aussi l'origine du jeton, faute d'une colonne pour elle : un
 * renouvellement cite celui (ou le code) dont il est né, un accès cite le
 * renouvellement délivré avec lui.
 */
const refreshFrom = (parent: string) => `refresh:${parent}`;
const accessWith = (refresh: string) => `access:${refresh}`;
const isKind = (kind: 'access' | 'refresh') => Like(`${kind}:%` as typeof kind);

const newSecret = (prefix: string) =>
  prefix + randomBytes(32).toString('base64url');

export interface NewGrant {
  userId: UserId;
  epoch: number;
  clientId: string;
  clientOrigin: McpWebClientOrigin;
  clientName: string | null;
  redirectUri: string;
  codeChallenge: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

/** Null : la preuve ne vaut rien, ou plus rien, sans dire pourquoi. */
export type Authentication =
  | { ctx: GrantContext }
  | { refusal: 'invalid' | 'not-entitled' | 'idle' };

const invalidGrant = () =>
  new OAuthError('invalid_grant', 'Invalid, expired or revoked grant');

/**
 * Autorisations et jetons. Toute modification se fait sous le verrou du compte,
 * comme la désactivation, l'effacement et les écritures d'outils : ce qui est
 * coupé l'est pour tous dès que la coupure rend la main.
 */
@Injectable()
export class WebGrants {
  private readonly logger = new Logger('McpWeb');
  private readonly refreshes = new RateLimit(30);

  constructor(private readonly db: McpDb, private readonly access: WebAccess) {}

  /** Dans la transaction de l'accord. Rend le code, qui n'existe en clair qu'ici. */
  async create(manager: EntityManager, grant: NewGrant): Promise<string> {
    const code = newSecret(CODE_PREFIX);
    const now = Date.now();
    await manager.insert(OAuthGrant, {
      ...grant,
      scope: SCOPE,
      resource: config().resource,
      codeHash: sha256(code),
      codeExpiresAt: now + CODE_LIFETIME,
      createdAt: now,
      expiresAt: now + GRANT_LIFETIME,
    });
    return code;
  }

  async exchange(body: Record<string, string>): Promise<TokenResponse> {
    const codeHash = sha256(body.code ?? '');
    return this.change(
      (manager) => manager.findOneBy(OAuthGrant, { codeHash }),
      body.client_id,
      async (manager, grant) => {
        const { id } = grant;
        const now = Date.now();
        const consumed = await manager.update(
          OAuthGrant,
          { id, codeUsedAt: IsNull() },
          { codeUsedAt: now },
        );
        if (consumed.affected !== 1) {
          // Un code vu deux fois a fuité : ce qu'il a déjà donné est repris.
          return this.revoke(manager, id, 'code-replayed');
        }
        // Le code est dépensé : un mauvais vérificateur ne se retente pas.
        if (
          grant.codeExpiresAt <= now ||
          (body.redirect_uri !== undefined &&
            body.redirect_uri !== grant.redirectUri) ||
          !provesChallenge(body.code_verifier, grant.codeChallenge) ||
          (await this.access.decide(manager, grant)).refusal
        ) {
          return this.revoke(manager, id, 'code-rejected');
        }
        return this.issue(manager, grant, codeHash);
      },
    );
  }

  async refresh(body: Record<string, string>): Promise<TokenResponse> {
    const hash = sha256(body.refresh_token ?? '');
    return this.change(
      async (manager) => {
        const token = await manager.findOneBy(OAuthToken, {
          hash,
          kind: isKind('refresh'),
        });
        return token && manager.findOneBy(OAuthGrant, { id: token.grantId });
      },
      body.client_id,
      async (manager, grant) => {
        const { refusal } = await this.access.decide(manager, grant);
        if (refusal === 'account-inactive') {
          return this.revoke(manager, grant.id, refusal);
        }
        // Compte endormi ou droit perdu : les jetons restent sans effet sur
        // `/mcp`, mais l'application reprend seule à la prochaine connexion.
        if (refusal && !isRecoverable(refusal)) return null;
        const now = Date.now();
        const token = await manager.findOneBy(OAuthToken, { hash });
        if (!token) return null;
        if (token.usedAt === null) {
          await manager.update(OAuthToken, { hash }, { usedAt: now });
          await this.dropSiblings(manager, token);
        } else {
          if (now - token.usedAt > REUSE_GRACE) {
            this.logger.warn(
              `Refresh token reused: connection ${grant.id} revoked`,
            );
            return this.revoke(manager, grant.id, 'refresh-reused');
          }
          const children = await manager.findBy(OAuthToken, {
            grantId: grant.id,
            kind: refreshFrom(hash),
          });
          // Un descendant a déjà servi : en rendre un autre ferait une seconde
          // lignée, que plus rien ne départagerait.
          if (
            children.length >= MAX_CHILDREN ||
            children.some(({ usedAt }) => usedAt !== null)
          ) {
            return null;
          }
        }
        if (!this.refreshes.take(grant.id)) {
          throw new OAuthError('temporarily_unavailable', 'Too many', 429);
        }
        return this.issue(manager, grant, hash);
      },
    );
  }

  /**
   * Un jeton présenté deux fois dans le délai a donné plusieurs suites. Dès que
   * l'une sert, les autres tombent avec leurs accès : il ne reste qu'une lignée,
   * et une copie volée ne survit pas à côté de l'originale.
   */
  private async dropSiblings(
    manager: EntityManager,
    { hash, grantId, kind }: OAuthToken,
  ): Promise<void> {
    const siblings = (await manager.findBy(OAuthToken, { grantId, kind }))
      .map((token) => token.hash)
      .filter((other) => other !== hash);
    if (!siblings.length) return;
    await manager.delete(OAuthToken, { grantId, hash: In(siblings) });
    await manager.delete(OAuthToken, {
      grantId,
      kind: In(siblings.map(accessWith)),
    });
  }

  /** Demandée par l'application : détenir le jeton suffit pour y renoncer. */
  async revokeToken(body: Record<string, string>): Promise<void> {
    const hash = sha256(body.token ?? '');
    try {
      await this.change(
        async (manager) => {
          const token = await manager.findOneBy(OAuthToken, { hash });
          return token && manager.findOneBy(OAuthGrant, { id: token.grantId });
        },
        body.client_id,
        (manager, grant) => this.revoke(manager, grant.id, 'client'),
      );
    } catch (error) {
      // Même réponse pour un jeton inconnu (RFC 7009, 2.2).
      if (!(error instanceof OAuthError)) throw error;
    }
  }

  /**
   * Trouve l'autorisation, prend le verrou du compte, la relit et agit. `act`
   * rend null pour refuser : la transaction est alors VALIDÉE, pour que les
   * révocations tiennent, et l'erreur n'est levée qu'après.
   */
  private async change<T>(
    find: (manager: EntityManager) => Promise<OAuthGrant | null>,
    clientId: string | undefined,
    act: (manager: EntityManager, grant: OAuthGrant) => Promise<T | null>,
  ): Promise<T> {
    const result = await this.db.write([], async (manager) => {
      const found = await find(manager);
      if (!found || found.clientId !== clientId) return null;
      try {
        await lockObservationOwner(manager, toUserId(found.userId));
      } catch (error) {
        if (error instanceof NotFoundException) return null;
        throw error;
      }
      const grant = await manager.findOneBy(OAuthGrant, { id: found.id });
      return grant && act(manager, grant);
    });
    if (result === null) throw invalidGrant();
    return result;
  }

  private async revoke(
    manager: EntityManager,
    id: number,
    revokeReason: string,
  ): Promise<null> {
    await manager.delete(OAuthToken, { grantId: id });
    // Leurs liens sont déjà morts avec la connexion : ceci rend la place.
    await manager.delete(McpFile, { grantId: id });
    await manager.update(
      OAuthGrant,
      { id, revokedAt: IsNull() },
      { revokedAt: Date.now(), revokeReason },
    );
    return null;
  }

  /**
   * L'ancien jeton d'accès vit jusqu'à son terme : des appels en parallèle
   * l'emploient encore, et une révocation l'arrête comme les autres.
   */
  private async issue(
    manager: EntityManager,
    grant: OAuthGrant,
    /** Empreinte du code ou du jeton présenté. */
    parent: string,
  ): Promise<TokenResponse> {
    const now = Date.now();
    const access = newSecret(ACCESS_PREFIX);
    const refresh = newSecret(REFRESH_PREFIX);
    const accessEnd = Math.min(now + ACCESS_LIFETIME, grant.expiresAt);
    await manager.delete(OAuthToken, {
      grantId: grant.id,
      expiresAt: LessThanOrEqual(now),
    });
    await manager.insert(OAuthToken, [
      {
        hash: sha256(access),
        grantId: grant.id,
        kind: accessWith(sha256(refresh)),
        expiresAt: accessEnd,
      },
      {
        hash: sha256(refresh),
        grantId: grant.id,
        kind: refreshFrom(parent),
        expiresAt: grant.expiresAt,
      },
    ]);
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: Math.floor((accessEnd - now) / SECOND),
      refresh_token: refresh,
      scope: grant.scope,
    };
  }

  /** Tout est relu à chaque demande : une coupure vaut dès l'appel suivant. */
  async authenticate(token: string): Promise<Authentication> {
    const hash = sha256(token);
    const { grant, decision } = await this.db.read(async (manager) => {
      const row = await manager.findOneBy(OAuthToken, {
        hash,
        kind: isKind('access'),
      });
      const found =
        row && row.expiresAt > Date.now()
          ? await manager.findOneBy(OAuthGrant, { id: row.grantId })
          : null;
      return {
        grant: found,
        decision: await this.access.decide(manager, found),
      };
    });
    const { refusal } = decision;
    if (refusal && isRecoverable(refusal)) return { refusal };
    if (!grant || decision.refusal !== null) {
      if (grant && refusal === 'account-inactive') {
        await this.db.write([], (manager) =>
          this.revoke(manager, grant.id, refusal),
        );
      }
      return { refusal: 'invalid' };
    }
    await this.touch(grant);
    return {
      ctx: {
        userId: toUserId(grant.userId),
        door: 'web',
        // La connexion, et non l'application : un ticket de confirmation donné
        // à l'une ne sert pas à une autre du même éditeur.
        clientId: `oauth-grant-${grant.id}`,
        clientName: contextName(grant),
        epoch: grant.epoch,
        access: decision.access,
        canElicit: false,
        grantId: grant.id,
      },
    };
  }

  private async touch({ id, lastUsedAt }: OAuthGrant): Promise<void> {
    const now = Date.now();
    if (lastUsedAt && now - lastUsedAt < LAST_USED_PRECISION) return;
    try {
      await this.db.write([], (manager) =>
        manager.update(OAuthGrant, { id }, { lastUsedAt: now }),
      );
    } catch {
      // Simple information d'affichage : elle ne doit pas refuser l'appel.
      this.logger.warn('Last use of a connection not recorded');
    }
  }

  /** Connexions encore valables. Un accord dont le code n'a pas servi n'en est pas une. */
  async list(
    userId: UserId,
    { signedInAt = 0 }: WebVisit,
  ): Promise<McpWebConnectionView[]> {
    const now = Date.now();
    const grants = await this.db.read(async (manager) => {
      const { enabled, epoch } = activationOf(
        await manager.findOneBy(McpSettings, { userId }),
      );
      if (!enabled) return [];
      return manager
        .createQueryBuilder(OAuthGrant, 'g')
        .where('g.userId = :userId', { userId })
        .andWhere('g.epoch = :epoch', { epoch })
        .andWhere('g.revokedAt IS NULL')
        .andWhere('g.codeUsedAt IS NOT NULL')
        .andWhere('g.expiresAt > :now', { now })
        .orderBy('g.createdAt', 'DESC')
        .addOrderBy('g.id', 'DESC')
        .getMany();
    });
    // Seule une connexion au site postérieure à l'accord vaut « vu » : sinon,
    // qui a volé une session effacerait lui-même l'avis de ce qu'il a ouvert.
    const unseen = grants.filter(
      ({ seenAt, createdAt }) => seenAt === null && createdAt < signedInAt,
    );
    if (unseen.length) {
      await this.db.write([], async (manager) => {
        for (const { id } of unseen) {
          await manager.update(
            OAuthGrant,
            { id, userId, seenAt: IsNull() },
            { seenAt: now },
          );
        }
      });
    }
    return grants.map((grant) => ({
      id: grant.id,
      application: describeApplication(grant),
      createdAt: grant.createdAt,
      lastUsedAt: grant.lastUsedAt,
      expiresAt: grant.expiresAt,
      isNew: grant.seenAt === null || grant.seenAt >= signedInAt,
    }));
  }

  /** Faux si la connexion n'existe pas, ou pas pour ce compte. */
  async disconnect(userId: UserId, id: number): Promise<boolean> {
    return this.db.write([], async (manager) => {
      await lockObservationOwner(manager, userId);
      const grant = await manager.findOneBy(OAuthGrant, {
        id,
        userId,
        revokedAt: IsNull(),
      });
      if (!grant) return false;
      await this.revoke(manager, id, 'user');
      return true;
    });
  }

  /**
   * Efface ce qui ne peut plus servir. Une autorisation révoquée reste jusqu'à
   * son terme ; ses jetons, eux, sont déjà partis.
   */
  async purge(now = Date.now()): Promise<void> {
    await this.db.write([], async (manager) => {
      await manager.delete(OAuthToken, { expiresAt: LessThanOrEqual(now) });
      await manager.delete(OAuthGrant, { expiresAt: LessThanOrEqual(now) });
      await manager.delete(OAuthGrant, {
        codeUsedAt: IsNull(),
        codeExpiresAt: LessThanOrEqual(now - ACCESS_LIFETIME),
      });
    });
  }
}

const isRecoverable = (
  refusal: AccessRefusal,
): refusal is 'idle' | 'not-entitled' =>
  refusal === 'idle' || refusal === 'not-entitled';

function provesChallenge(verifier: unknown, challenge: string): boolean {
  if (
    typeof verifier !== 'string' ||
    !/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)
  ) {
    return false;
  }
  const given = createHash('sha256').update(verifier).digest();
  const expected = Buffer.from(challenge, 'base64url');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function config() {
  const found = webDoorConfig();
  if (!found) throw new Error('MCP web door is not configured');
  return found;
}
