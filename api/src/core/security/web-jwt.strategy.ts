import { Request } from 'express';
import { WEB_SESSION_PATH } from '../../web-http';
import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import {
  WEB_AUDIENCE,
  WebSessionService,
  WebClaims,
} from './services/web-session.service';

// Éviter qu’un en-tête ambigu ne soit interprété différemment par Passport
// et le proxy. Node peut ne conserver que le premier Authorization.
function webBearer(request: Request): string | null {
  const header = request.headers.authorization;
  if (!header || header.length > 8192) return null;
  let count = 0;
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    if (request.rawHeaders[i].toLowerCase() === 'authorization') count++;
  }
  if (count !== 1) return null;
  return (
    /^Bearer +([a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+)$/i.exec(header)?.[1] ??
    null
  );
}

@Injectable()
export class WebJwtStrategy extends PassportStrategy(Strategy, 'jwt-user') {
  constructor(private readonly sessions: WebSessionService) {
    super({
      jwtFromRequest: webBearer,
      secretOrKey: process.env.JWT_SECRET as string,
      algorithms: ['HS256'],
      audience: WEB_AUDIENCE,
      passReqToCallback: true,
    });
  }

  validate(request: Request, payload: WebClaims) {
    // Utiliser la route résolue par Express, jamais une URL fournie par le client.
    const revoking =
      request.method === 'DELETE' && request.route.path === WEB_SESSION_PATH;
    return this.sessions.authenticate(payload, revoking);
  }
}
