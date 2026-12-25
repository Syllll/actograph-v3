import { lockObservationOwner } from '@core/observations/services/observation-quota';
import { ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { User } from '@users/entities/user.entity';
import { EntityManager } from 'typeorm';
import type { UserId } from '../contracts/context';
import type {
  McpWebDecisionResponse,
  McpWebError,
  McpWebRequestView,
} from '../contracts/web-api';
import type { McpWebClientOrigin } from '../contracts/web-api';
import { activationOf, McpActivation } from '../db/activation';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { OAuthUsedRequest } from '../db/entities/oauth-used-request.entity';
import { McpDb } from '../db/mcp-db';
import { McpEntitlement } from '../settings/entitlement';
import {
  loginTooOld,
  recordWebStatus,
  signedInRecently,
  WebVisit,
} from '../settings/settings.service';
import { describeApplication } from './application-view';
import { allowsRedirect, WebClients } from './clients.service';
import { onlyRecognizedClients, SCOPE, webDoorConfig } from './config';
import { WebGrants } from './grants.service';
import { OAuthError } from './oauth-error';
import { callbackUrl } from './redirect-uris';
import { seal, sha256, unseal } from './seal';
import { randomUUID } from 'node:crypto';

const REQUEST_LIFETIME = 5 * 60_000;
const MAX_STATE = 4096;

/** Demande contrôlée, telle qu'elle voyage dans son jeton scellé. */
interface SealedRequest {
  jti: string;
  exp: number;
  /** Adresse publique du serveur au moment de la demande. */
  iss: string;
  clientId: string;
  clientOrigin: McpWebClientOrigin;
  clientName: string | null;
  redirectUri: string;
  codeChallenge: string;
  state?: string;
}

/** Demande d'autorisation : contrôle, écran d'accord, décision. */
@Injectable()
export class WebAuthorization {
  constructor(
    private readonly db: McpDb,
    private readonly entitlement: McpEntitlement,
    private readonly clients: WebClients,
    private readonly grants: WebGrants,
  ) {}

  /**
   * Rend l'adresse où envoyer le navigateur. Tant que l'application et son
   * adresse de retour ne sont pas prouvées, une erreur est levée au lieu d'une
   * redirection : rien ne part vers une adresse inconnue. Une application non
   * reconnue a déclaré son adresse elle-même, sans rien prouver : le navigateur
   * n'y va qu'après un choix sur l'écran d'accord. Sinon un lien vers ActoGraph
   * mènerait n'importe qui n'importe où.
   */
  async begin(
    query: Record<string, unknown>,
    address: string,
  ): Promise<string> {
    const { issuer, resource, origin } = config();
    const client = await this.clients.find(query.client_id, address);
    const redirectUri = query.redirect_uri;
    if (!allowsRedirect(client, redirectUri)) {
      throw new OAuthError('invalid_request', 'redirect_uri is not allowed');
    }
    const state = typeof query.state === 'string' ? query.state : undefined;
    if (state && state.length > MAX_STATE) {
      throw new OAuthError('invalid_request', 'state is too long');
    }
    const reject = (error: string) => {
      if (client.origin !== 'recognized') {
        throw new OAuthError(error, 'This authorization request is not valid');
      }
      return callbackUrl(redirectUri, { error, state, iss: issuer });
    };
    const names = [
      'response_type',
      'response_mode',
      'code_challenge',
      'code_challenge_method',
      'scope',
      'state',
      'resource',
    ];
    if (
      names.some(
        (name) => query[name] !== undefined && typeof query[name] !== 'string',
      ) ||
      (query.response_mode ?? 'query') !== 'query'
    ) {
      return reject('invalid_request');
    }
    if (query.response_type !== 'code') {
      return reject('unsupported_response_type');
    }
    const codeChallenge = query.code_challenge;
    if (
      query.code_challenge_method !== 'S256' ||
      typeof codeChallenge !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)
    ) {
      return reject('invalid_request');
    }
    // Absente, elle ne peut désigner que la seule ressource de ce serveur.
    if (query.resource !== undefined && query.resource !== resource) {
      return reject('invalid_target');
    }
    if (query.scope && !String(query.scope).split(' ').includes(SCOPE)) {
      return reject('invalid_scope');
    }
    const request: SealedRequest = {
      jti: randomUUID(),
      exp: Date.now() + REQUEST_LIFETIME,
      iss: issuer,
      clientId: client.clientId,
      clientOrigin: client.origin,
      clientName: client.name,
      redirectUri,
      codeChallenge,
      state,
    };
    // Dans le fragment : ni les journaux des serveurs, ni l'en-tête `Referer`
    // ne le voient.
    return `${origin}/#/connect?request=${seal('request', request)}`;
  }

  async describe(
    userId: UserId,
    session: WebVisit,
    sealed: string,
  ): Promise<McpWebRequestView> {
    const request = open(sealed);
    return this.db.write([], async (manager) => {
      await lockObservationOwner(manager, userId);
      const { enabled } = await seenActivation(manager, userId, session);
      // Fonction éteinte : rien n'est écrit, la demande n'est à personne.
      if (enabled) await this.claim(manager, userId, sealed, request);
      const user = await manager.findOneByOrFail(User, { id: userId });
      const { entitled, access } = await this.entitlement.check(
        manager,
        userId,
      );
      return {
        application: describeApplication(request),
        account: { username: user.fullname },
        access,
        expiresAt: request.exp,
        blocker: !enabled
          ? 'disabled'
          : !entitled
          ? 'not-entitled'
          : !signedInRecently(session)
          ? 'login-too-old'
          : null,
      };
    });
  }

  async approve(
    userId: UserId,
    session: WebVisit,
    sealed: string,
  ): Promise<McpWebDecisionResponse> {
    const request = open(sealed);
    const code = await this.db.write([], async (manager) => {
      // Une désactivation simultanée passe avant, et bloque ; ou après, et
      // révoque l'autorisation créée ici.
      await lockObservationOwner(manager, userId);
      const { enabled, epoch } = await seenActivation(manager, userId, session);
      if (!enabled) throw refused('MCP_DISABLED', 'AI access is turned off');
      const { entitled } = await this.entitlement.check(manager, userId);
      if (!entitled) {
        throw refused(
          'MCP_NOT_ENTITLED',
          'AI access is not available for this account',
        );
      }
      if (!signedInRecently(session)) throw loginTooOld();
      await this.claim(manager, userId, sealed, request, true);
      const { clientId, clientOrigin, clientName, redirectUri } = request;
      return this.grants.create(manager, {
        userId,
        epoch,
        clientId,
        clientOrigin,
        clientName,
        redirectUri,
        codeChallenge: request.codeChallenge,
      });
    });
    return redirect(request, { code });
  }

  async deny(userId: UserId, sealed: string): Promise<McpWebDecisionResponse> {
    const request = open(sealed);
    await this.db.write([], async (manager) => {
      await lockObservationOwner(manager, userId);
      // Fonction éteinte : la demande ne peut de toute façon pas aboutir.
      const settings = await manager.findOneBy(McpSettings, { userId });
      if (activationOf(settings).enabled) {
        await this.claim(manager, userId, sealed, request, true);
      }
    });
    return redirect(request, { error: 'access_denied' });
  }

  /** La demande appartient au premier compte qui l'ouvre, et ne sert qu'une fois. */
  private async claim(
    manager: EntityManager,
    userId: UserId,
    sealed: string,
    { exp }: SealedRequest,
    consume = false,
  ): Promise<void> {
    const hash = sha256(sealed);
    // Deux comptes peuvent l'ouvrir au même instant : le second ne fait rien.
    await manager
      .createQueryBuilder()
      .insert()
      .into(OAuthUsedRequest)
      .values({ hash, userId, expiresAt: exp, usedAt: null })
      .orIgnore()
      .execute();
    const claimed = await manager.findOneBy(OAuthUsedRequest, { hash });
    if (claimed?.userId !== userId || claimed.usedAt !== null) throw invalid();
    if (consume) {
      await manager.update(OAuthUsedRequest, { hash }, { usedAt: Date.now() });
    }
  }

  async purge(now = Date.now()): Promise<void> {
    await this.db.write([], (manager) =>
      manager
        .createQueryBuilder()
        .delete()
        .from(OAuthUsedRequest)
        .where('"expiresAt" <= :now', { now })
        .execute(),
    );
  }
}

function config() {
  const found = webDoorConfig();
  if (!found) throw new Error('MCP web door is not configured');
  return found;
}

/** Activation du compte. Allumée, note aussi le statut vu à la connexion. */
async function seenActivation(
  manager: EntityManager,
  userId: UserId,
  session: WebVisit,
): Promise<McpActivation> {
  const activation = activationOf(
    await manager.findOneBy(McpSettings, { userId }),
  );
  if (activation.enabled) await recordWebStatus(manager, userId, session);
  return activation;
}

function open(sealed: string): SealedRequest {
  const request = unseal<SealedRequest>('request', sealed);
  if (
    !request ||
    request.exp <= Date.now() ||
    request.iss !== config().issuer ||
    (onlyRecognizedClients() && request.clientOrigin !== 'recognized')
  ) {
    throw invalid();
  }
  return request;
}

const redirect = (
  { redirectUri, state, iss }: SealedRequest,
  answer: { code: string } | { error: string },
): McpWebDecisionResponse => ({
  redirectTo: callbackUrl(redirectUri, { ...answer, state, iss }),
});

const refused = (code: McpWebError['code'], message: string) =>
  new ForbiddenException({ statusCode: 403, code, message } as McpWebError);

const invalid = () =>
  new HttpException(
    {
      statusCode: 400,
      code: 'MCP_REQUEST_INVALID',
      message: 'This request is invalid, expired or already used',
    } as McpWebError,
    400,
  );
