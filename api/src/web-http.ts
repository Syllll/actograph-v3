import { HttpException, HttpStatus } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ErrorRequestHandler, json, RequestHandler, urlencoded } from 'express';

export const WEB_SESSION_PATH = '/security/web/session';

export function validateWebConfig(env: NodeJS.ProcessEnv) {
  if (env.DB_TYPE !== 'better-sqlite3' || !env.DB_NAME?.trim()) {
    throw new Error('Web mode requires DB_TYPE=better-sqlite3 and DB_NAME');
  }
  for (const key of ['JWT_SECRET', 'ACTOGRAPH_SITE_API_URL', 'FRONTEND_URL']) {
    if (!env[key]?.trim()) throw new Error('Missing ' + key);
  }
  for (const key of ['ACTOGRAPH_SITE_API_URL', 'FRONTEND_URL']) {
    let url: URL;
    try {
      url = new URL(env[key] ?? '');
    } catch {
      throw new Error('Invalid ' + key);
    }
    const protocols =
      env.NODE_ENV === 'production' ? ['https:'] : ['https:', 'http:'];
    if (
      !protocols.includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (key === 'FRONTEND_URL' && env[key] !== url.origin)
    ) {
      throw new Error('Invalid ' + key);
    }
  }
}

/** Compteurs en mémoire, une seule instance d'API et une seule fenêtre retenue. */
export class MinuteLimit {
  private minute = -1;
  private readonly counts = new Map<string | number, number>();

  constructor(private readonly max: number) {}

  check(key: string | number) {
    const current = Math.floor(Date.now() / 60_000);
    if (this.minute !== current) {
      this.counts.clear();
      this.minute = current;
    }
    const count = this.counts.get(key) ?? 0;
    if (count >= this.max || (!count && this.counts.size >= 10000)) {
      throw new HttpException(
        'Too many requests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.counts.set(key, count + 1);
  }
}

function perIp(limit: number): RequestHandler {
  const counter = new MinuteLimit(limit);
  return (req, res, next) => {
    try {
      counter.check(req.ip || 'unknown');
    } catch {
      res.set('Retry-After', String(60 - (Math.floor(Date.now() / 1000) % 60)));
      res.status(429).json({ message: 'Too many requests' });
      return;
    }
    next();
  };
}

const headers: RequestHandler = (req, res, next) => {
  res.set({
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
};

const parserError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  // SyntaxError peut contenir un extrait du JSON, y compris un jeton.
  const status = error.status === 413 ? 413 : 400;
  res
    .status(status)
    .json({ message: status === 413 ? 'Payload too large' : 'Invalid body' });
};

export function configureWebHttp(app: NestExpressApplication) {
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(headers);
  // Une salle de cours peut partager une même IP. Les limites plus fines
  // portent sur les comptes vérifiés dans WebSessionService.
  app.use(perIp(18000));
  const exchanges = perIp(180);
  app.use(WEB_SESSION_PATH, ((req, res, next) => {
    if (req.method === 'POST') return exchanges(req, res, next);
    next();
  }) as RequestHandler);
  app.use('/auth-jwt/refreshToken', perIp(1800));
  app.use(
    [WEB_SESSION_PATH, '/auth-jwt/refreshToken'],
    json({ limit: '16kb' }),
    urlencoded({ extended: false, limit: '16kb' }),
  );
  app.use(json({ limit: '25mb' }));
  app.use(urlencoded({ extended: false, limit: '25mb' }));
  app.use(parserError);
}
