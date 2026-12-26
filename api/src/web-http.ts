import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import {
  ErrorRequestHandler,
  json,
  RequestHandler,
  Response,
  urlencoded,
} from 'express';
import { QueryFailedError } from 'typeorm';
import { validateWebDatabase } from '../config/web-database';
import { addressKey } from './mcp/web/addresses';
import { validateWebDoor, webDoorConfig } from './mcp/web/config';

export const WEB_SESSION_PATH = '/security/web/session';

export function validateWebConfig(env: NodeJS.ProcessEnv) {
  validateWebDatabase(env);
  if ((env.JWT_SECRET?.trim().length ?? 0) < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters long');
  }
  for (const key of ['ACTOGRAPH_SITE_API_URL', 'FRONTEND_URL']) {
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
  validateWebDoor(env);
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
      counter.check(addressKey(req.ip));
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
  const status = [413, 415].includes(error.status) ? error.status : 400;
  res
    .status(status)
    .json({ message: status === 413 ? 'Payload too large' : 'Invalid body' });
};

// Ne jamais journaliser une requête TypeORM, ses paramètres ou son détail SQL.
@Catch(QueryFailedError)
class WebQueryErrorFilter implements ExceptionFilter {
  catch(error: QueryFailedError, host: ArgumentsHost) {
    const code = (error.driverError as { code?: unknown } | undefined)?.code;
    Logger.error(
      typeof code === 'string' && /^[A-Z0-9]{5}$/.test(code)
        ? 'Database error (SQLSTATE ' + code + ')'
        : 'Database error',
      'WebAPI',
    );
    host.switchToHttp().getResponse<Response>().status(500).json({
      message: 'Internal server error',
    });
  }
}

/**
 * Routes de la porte MCP du web (`mcp/web/`). Mêmes règles qu'Express pour la
 * casse et la barre finale : une adresse servie par la route ne doit pas
 * échapper à ces exceptions, ni l'inverse.
 */
const OAUTH_FORM = /^\/oauth\/(token|revoke)\/?$/i;
const OAUTH_REGISTER = /^\/oauth\/register\/?$/i;
const OAUTH_AUTHORIZE = /^\/oauth\/authorize\/?$/i;
const OAUTH_DISCOVERY =
  /^\/\.well-known\/oauth-(protected-resource|authorization-server)(\/|$)/i;
const MCP = /^\/mcp\/?$/i;
/** Téléchargement par lien : la forme exacte, et aucune de ses voisines. */
const MCP_FILE = /^\/mcp-files\/[^/]+\/[^/]+\/?$/i;
const MCP_DOOR = [
  OAUTH_FORM,
  OAUTH_REGISTER,
  OAUTH_AUTHORIZE,
  OAUTH_DISCOVERY,
  MCP,
  MCP_FILE,
];
const isOneOf = (routes: RegExp[], path: string) =>
  routes.some((route) => route.test(path));

function webRequestPolicy(
  origin: string | undefined,
  mcpDoor: boolean,
): RequestHandler {
  return (req, res, next) => {
    // Appelées par des applications, sans session ni cookie : l'origine n'y
    // protège rien. Elle reste contrôlée sur `/mcp` et sur l'écran d'accord.
    const anyOrigin =
      mcpDoor &&
      isOneOf([OAUTH_FORM, OAUTH_REGISTER, OAUTH_DISCOVERY], req.path);
    if (
      !anyOrigin &&
      req.headers.origin !== undefined &&
      req.headers.origin !== origin
    ) {
      res.status(403).json({ message: 'Forbidden origin' });
      return;
    }
    const hasBody =
      req.headers['transfer-encoding'] ||
      Number(req.headers['content-length']) > 0;
    const upload =
      req.method === 'POST' &&
      /^\/(projects\/import|observations\/(import|\d+\/exchange\/legacy-protocol))\/?$/i.test(
        req.path,
      );
    const form = mcpDoor && OAUTH_FORM.test(req.path);
    if (
      hasBody &&
      !req.is(
        form ? 'application/x-www-form-urlencoded' : 'application/json',
      ) &&
      !(upload && req.is('multipart/form-data'))
    ) {
      res.status(415).json({ message: 'Unsupported media type' });
      return;
    }
    next();
  };
}

/**
 * Express 5 n'interprète plus `filtre[a]=1` et ignorerait ce paramètre.
 * Conserver l'analyse d'Express 4 pour que les pipes refusent ces requêtes.
 */
export function keepNestedQueryParsing(app: NestExpressApplication) {
  app.set('query parser', 'extended');
}

export function configureWebHttp(
  app: NestExpressApplication,
  origin = process.env.FRONTEND_URL,
) {
  app.useGlobalFilters(new WebQueryErrorFilter());
  app.set('trust proxy', 1);
  keepNestedQueryParsing(app);
  app.disable('x-powered-by');
  app.use(headers);
  // Une salle de cours peut partager une même IP. Les limites plus fines
  // portent sur les comptes vérifiés dans WebSessionService.
  const mcpDoor = webDoorConfig() !== null;
  const everyone = perIp(18000);
  app.use(((req, res, next) => {
    // La porte MCP a ses propres compteurs (`mcp/web/`).
    if (mcpDoor && isOneOf(MCP_DOOR, req.path)) return next();
    return everyone(req, res, next);
  }) as RequestHandler);
  app.use(webRequestPolicy(origin, mcpDoor));
  const exchanges = perIp(180);
  app.use(WEB_SESSION_PATH, ((req, res, next) => {
    if (req.method === 'POST') return exchanges(req, res, next);
    next();
  }) as RequestHandler);
  app.use('/auth-jwt/refreshToken', perIp(1800));
  app.use(
    [WEB_SESSION_PATH, '/auth-jwt/refreshToken'],
    json({ limit: '16kb', inflate: false }),
  );
  const business = json({ limit: '25mb', inflate: false });
  const small = json({ limit: '16kb', inflate: false });
  const form = urlencoded({
    extended: false,
    limit: '16kb',
    parameterLimit: 50,
    inflate: false,
  });
  app.use(((req, res, next) => {
    if (mcpDoor) {
      // Lu par la route elle-même, une fois le jeton contrôlé.
      if (MCP.test(req.path)) return next();
      if (OAUTH_FORM.test(req.path)) return form(req, res, next);
      if (isOneOf(MCP_DOOR, req.path)) return small(req, res, next);
    }
    return business(req, res, next);
  }) as RequestHandler);
  app.use(parserError);
}
