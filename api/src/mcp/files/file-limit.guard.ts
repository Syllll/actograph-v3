import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { addressKey } from '../web/addresses';
import { RateLimit } from '../web/limits';
import { tooManyRequests } from '../web/oauth-limit.guard';

/** Par adresse et par minute. Une salle de cours peut n'en avoir qu'une. */
export const DOWNLOADS_PER_MINUTE = 120;

/** Le secret ne se devine pas : ceci borne la charge, pas les essais. */
@Injectable()
export class FileLimitGuard implements CanActivate {
  private readonly limit = new RateLimit(DOWNLOADS_PER_MINUTE);

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    if (!this.limit.take(addressKey(http.getRequest<Request>().ip))) {
      throw tooManyRequests(http.getResponse<Response>());
    }
    return true;
  }
}
