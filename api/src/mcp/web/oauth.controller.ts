import {
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Query,
  Redirect,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { QuietErrorsFilter } from './quiet-errors.filter';
import { PublicWebRoute } from '@users/guards/web-route.guard';
import type { Request } from 'express';
import { addressKey } from './addresses';
import { WebAuthorization } from './authorization.service';
import { WebClients } from './clients.service';
import { SCOPE, webDoorConfig } from './config';
import { TokenResponse, WebGrants } from './grants.service';
import { OAuthError } from './oauth-error';
import { OAuthLimitGuard } from './oauth-limit.guard';

const { path, issuer, resource } = webDoorConfig() ?? {
  path: '',
  issuer: '',
  resource: '',
};
const NO_STORE = ['Cache-Control', 'no-store'] as const;
const NO_REFERRER = ['Referrer-Policy', 'no-referrer'] as const;

/**
 * Serveur d'autorisation. Aucune de ces routes ne connaît l'utilisateur, et
 * aucune n'écrit en base avant d'avoir reçu un code ou un jeton délivré ici :
 * `@PublicWebRoute()` est voulu sur chacune, la liste est figée par un test.
 */
@Controller()
@UseFilters(QuietErrorsFilter)
@UseGuards(OAuthLimitGuard)
export class OAuthController {
  constructor(
    private readonly authorization: WebAuthorization,
    private readonly clients: WebClients,
    private readonly grants: WebGrants,
  ) {}

  @Get([
    ...new Set([
      '.well-known/oauth-protected-resource',
      `.well-known/oauth-protected-resource${path}/mcp`,
    ]),
  ])
  @PublicWebRoute()
  protectedResource() {
    return {
      resource,
      authorization_servers: [issuer],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ['header'],
      resource_name: 'ActoGraph',
    };
  }

  @Get([
    ...new Set([
      '.well-known/oauth-authorization-server',
      `.well-known/oauth-authorization-server${path}`,
    ]),
  ])
  @PublicWebRoute()
  authorizationServer() {
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [SCOPE, 'offline_access'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    };
  }

  @Get('oauth/authorize')
  @PublicWebRoute()
  @Header(...NO_STORE)
  @Header(...NO_REFERRER)
  @Redirect()
  async authorize(
    @Req() req: Request,
    @Query() query: Record<string, unknown>,
  ): Promise<{ url: string; statusCode: number }> {
    const url = await this.authorization.begin(query, addressKey(req.ip));
    return { url, statusCode: 302 };
  }

  @Post('oauth/register')
  @HttpCode(201)
  @PublicWebRoute()
  @Header(...NO_STORE)
  register(@Req() req: Request) {
    return {
      ...this.clients.register(req.body),
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }

  @Post('oauth/token')
  @HttpCode(200)
  @PublicWebRoute()
  @Header(...NO_STORE)
  @Header('Pragma', 'no-cache')
  async token(@Req() req: Request): Promise<TokenResponse> {
    const body = readForm(req);
    // `resource` absente : le jeton reste lié à la seule ressource du serveur.
    if (body.resource !== undefined && body.resource !== resource) {
      throw new OAuthError('invalid_target', 'Unknown resource');
    }
    switch (body.grant_type) {
      case 'authorization_code':
        return this.grants.exchange(body);
      case 'refresh_token':
        return this.grants.refresh(body);
      default:
        throw new OAuthError(
          'unsupported_grant_type',
          'Only authorization_code and refresh_token are supported',
        );
    }
  }

  @Post('oauth/revoke')
  @HttpCode(200)
  @PublicWebRoute()
  @Header(...NO_STORE)
  async revoke(@Req() req: Request): Promise<void> {
    await this.grants.revokeToken(readForm(req));
  }
}

/** Formulaire d'un client public : aucun champ répété, aucun secret. */
function readForm(req: Request): Record<string, string> {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (Object.values(body).some((value) => typeof value !== 'string')) {
    throw new OAuthError('invalid_request', 'Repeated parameter');
  }
  const form = body as Record<string, string>;
  if (
    req.headers.authorization ||
    form.client_secret ||
    form.client_assertion ||
    !form.client_id
  ) {
    throw new OAuthError(
      'invalid_client',
      'Only public clients are supported: send client_id and no secret',
      401,
    );
  }
  return form;
}
