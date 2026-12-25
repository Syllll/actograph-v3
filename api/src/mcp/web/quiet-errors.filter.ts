import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

/**
 * Ces routes manipulent des codes et des jetons : le message d'une erreur
 * inattendue peut en citer un. Ni le journal ni la réponse ne le reprennent.
 */
@Catch()
export class QuietErrorsFilter implements ExceptionFilter {
  private readonly logger = new Logger('McpWeb');

  catch(error: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException && !res.headersSent) {
      res.status(error.getStatus()).json(error.getResponse());
      return;
    }
    const { code, name } = (error ?? {}) as NodeJS.ErrnoException;
    this.logger.error(`Request failed (${code ?? name ?? 'unknown'})`);
    if (res.headersSent) res.destroy();
    else {
      res
        .status(500)
        .json({ error: 'server_error', message: 'Internal server error' });
    }
  }
}
