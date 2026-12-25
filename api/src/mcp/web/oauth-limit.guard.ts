import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { addressKey } from './addresses';
import { RateLimit, secondsToNextMinute } from './limits';

/** Répond 429 avec le délai à attendre. */
export function tooManyRequests(res: Response): HttpException {
  res.setHeader('Retry-After', String(secondsToNextMinute()));
  return new HttpException(
    {
      error: 'temporarily_unavailable',
      error_description: 'Too many requests, try again in a minute',
    },
    429,
  );
}

/**
 * Débit par adresse, large : les applications hébergées partagent quelques
 * adresses pour tous leurs utilisateurs, et une salle de cours une seule.
 */
@Injectable()
export class OAuthLimitGuard implements CanActivate {
  private readonly limit = new RateLimit(900);

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    if (!this.limit.take(addressKey(http.getRequest<Request>().ip))) {
      throw tooManyRequests(http.getResponse<Response>());
    }
    return true;
  }
}
