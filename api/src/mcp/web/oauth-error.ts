import { HttpException } from '@nestjs/common';

/** Refus au format OAuth (RFC 6749, 5.2). Le message ne cite jamais la demande. */
export class OAuthError extends HttpException {
  constructor(readonly error: string, description: string, status = 400) {
    super({ error, error_description: description }, status);
  }
}
