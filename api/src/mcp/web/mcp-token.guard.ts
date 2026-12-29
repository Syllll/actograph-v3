import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { GrantContext } from '../db/mcp-db';
import { addressKey } from './addresses';
import { SCOPE, webDoorConfig } from './config';
import { ACCESS_PREFIX, WebGrants } from './grants.service';
import { RateLimit } from './limits';
import { tooManyRequests } from './oauth-limit.guard';

export type McpRequest = Request & { mcp?: GrantContext };

const REFUSALS = {
  'not-entitled': [
    'not_entitled',
    'AI access is not available for this ActoGraph account at the moment. The user can check it in ActoGraph preferences.',
  ],
  idle: [
    'sign_in_required',
    'The user has not signed in to ActoGraph for several days. Access resumes as soon as they sign in to ActoGraph on the web.',
  ],
} as const;

/**
 * Seule protection de `/mcp`, que la garde de session laisse passer. Le corps
 * de la demande n'a pas encore été lu, et ne le sera pas en cas de refus.
 */
@Injectable()
export class McpTokenGuard implements CanActivate {
  private readonly perAddress = new RateLimit(3000);
  private readonly perAccount = new RateLimit(240);

  constructor(private readonly grants: WebGrants) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<McpRequest>();
    const res = http.getResponse<Response>();
    if (!this.perAddress.take(addressKey(req.ip))) throw tooManyRequests(res);
    const token = bearer(req);
    if (!token) {
      throw unauthorized(res, req.headers.authorization !== undefined);
    }
    const found = await this.grants.authenticate(token);
    if ('refusal' in found) {
      if (found.refusal === 'invalid') throw unauthorized(res, true);
      // Sans défi : se reconnecter depuis l'application n'y changerait rien.
      const [error, description] = REFUSALS[found.refusal];
      throw new HttpException({ error, error_description: description }, 403);
    }
    if (!this.perAccount.take(found.ctx.userId)) throw tooManyRequests(res);
    req.mcp = found.ctx;
    return true;
  }
}

/** Un seul en-tête, une seule forme : pas d'interprétation divergente. */
function bearer(req: Request): string | null {
  const names = req.rawHeaders.filter((_, index) => index % 2 === 0);
  if (names.filter((n) => n.toLowerCase() === 'authorization').length !== 1) {
    return null;
  }
  const token = /^Bearer +([\w-]+)$/i.exec(
    req.headers.authorization ?? '',
  )?.[1];
  return token?.length === ACCESS_PREFIX.length + 43 &&
    token.startsWith(ACCESS_PREFIX)
    ? token
    : null;
}

/** Le défi dit au client où commencer la connexion (RFC 9728, 5.1). */
export function unauthorized(res: Response, presented: boolean): HttpException {
  const metadata = webDoorConfig()?.resourceMetadata ?? '';
  res.setHeader(
    'WWW-Authenticate',
    `Bearer resource_metadata="${metadata}", scope="${SCOPE}"` +
      (presented ? ', error="invalid_token"' : ''),
  );
  return new HttpException(
    {
      error: presented ? 'invalid_token' : 'unauthorized',
      error_description: presented
        ? 'This access is invalid, expired or was turned off by the user'
        : 'Connect through OAuth first',
    },
    401,
  );
}
