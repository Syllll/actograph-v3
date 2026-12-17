import { Request } from 'express';
import { WEB_SESSION_PATH } from '../../web-http';
import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import {
  WEB_AUDIENCE,
  WebSessionService,
  WebClaims,
} from './services/web-session.service';

@Injectable()
export class WebJwtStrategy extends PassportStrategy(Strategy, 'jwt-user') {
  constructor(private readonly sessions: WebSessionService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: process.env.JWT_SECRET,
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
