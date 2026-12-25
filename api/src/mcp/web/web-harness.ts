/**
 * Banc d'essai de la porte web : la vraie application (`AppModule`), ses
 * gardes et ses sessions, derrière un mandataire qui retire `/api` comme celui
 * de l'hébergement. Seuls le site de comptes et le réseau sortant sont simulés.
 *
 *   const s = await startWebDoor();
 *   const alice = await s.signIn(1);             // compte professionnel du site
 *   await s.enable(alice);
 *   const tokens = await s.connect(alice);       // accord puis échange du code
 *   await s.mcp(tokens.access_token);            // appel d'un outil
 *   await s.stop();
 *
 * `ACTOGRAPH_PG_TEST=1` : un schéma neuf de la base jetable `actograph_ci`.
 */
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import axios from 'axios';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, RequestListener, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';

export const usePostgres = process.env.ACTOGRAPH_PG_TEST === '1';
const DAY = 86_400_000;

export const CLAUDE = {
  client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
};

export interface Session {
  siteId: number;
  token: string;
  userId: number;
}

export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

type Params = Record<string, string | undefined>;

export const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
  };
};

const defined = (params: Params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined) as [
      string,
      string,
    ][],
  );

export type WebDoorHarness = Awaited<ReturnType<typeof startWebDoor>>;

/** `publicPath` : null pour une API sans `MCP_PUBLIC_URL`. */
export async function startWebDoor({
  publicPath = '/api' as string | null,
  env = {} as Record<string, string>,
} = {}) {
  const originalEnv = process.env;
  const dir = mkdtempSync(join(tmpdir(), 'actograph-web-door-'));
  let handle: RequestListener = () => undefined;
  const http: Server = createServer((req, res) => {
    const url = req.url ?? '/';
    if (url.startsWith('/api/')) req.url = url.slice(4);
    else if (!url.startsWith('/.well-known/oauth-')) {
      res.writeHead(404).end();
      return;
    }
    handle(req, res);
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const schema = 'mcp_' + randomUUID().replace(/-/g, '');

  process.env = {
    ...(process.env.PATH && { PATH: process.env.PATH }),
    NODE_ENV: 'test',
    JWT_SECRET: 'isolated-test-key-isolated-test-key',
    FRONTEND_URL: origin,
    ACTOGRAPH_SITE_API_URL: 'https://site.invalid/api',
    ...(publicPath !== null && { MCP_PUBLIC_URL: origin + publicPath }),
    ...(usePostgres
      ? {
          DB_TYPE: 'postgres',
          DB_HOST: originalEnv.DB_HOST,
          DB_PORT: originalEnv.DB_PORT,
          DB_NAME: originalEnv.DB_NAME,
          DB_USERNAME: originalEnv.DB_USERNAME,
          DB_PASSWORD: originalEnv.DB_PASSWORD,
          PGOPTIONS: `-c search_path=${schema}`,
        }
      : { DB_TYPE: 'better-sqlite3', DB_NAME: join(dir, 'web.sqlite') }),
    ...env,
  };
  if (usePostgres) await createSchema(originalEnv, schema);

  /** Fin des droits de chaque compte du site ; null pour un étudiant. */
  const professional = new Map<number, number | null | undefined>();
  const site = jest.spyOn(axios, 'get').mockImplementation(async (url, cfg) => {
    const id = Number(
      String(cfg?.headers?.Authorization).replace(/^Bearer site-/, ''),
    );
    if (url.endsWith('/licenses/web-access')) {
      const until = professional.has(id)
        ? professional.get(id)
        : Date.now() + DAY;
      if (until === undefined) throw new Error('site down');
      return { status: 200, data: { userId: id, professionalUntil: until } };
    }
    return {
      status: 200,
      data: { id, firstname: `Compte ${id}`, lastname: null },
    };
  });

  /** Documents d'identité servis par un faux Internet. */
  const documents = new Map<string, unknown>();
  const fetched: string[] = [];
  const { AppModule } = await import('../../app.module');
  const { configureWebHttp } = await import('../../web-http');
  const { MetadataFetcher } = await import('./metadata-fetcher');
  const module: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(MetadataFetcher)
    .useValue({
      async fetch(url: string) {
        fetched.push(url);
        if (!documents.has(url)) throw new Error('refused');
        return documents.get(url);
      },
    })
    .compile();
  const app = module.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  configureWebHttp(app);
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      validationError: { target: false, value: false },
    }),
  );
  await app.init();
  handle = app.getHttpAdapter().getInstance();
  const db = app.get(DataSource);

  const api = origin + '/api';
  const call = (path: string, init: RequestInit = {}) =>
    fetch(api + path, { redirect: 'manual', ...init });
  const form = (path: string, body: Params, headers = {}) =>
    call(path, { method: 'POST', headers, body: defined(body) });
  /** Appel de l'interface, avec la session de l'application. */
  const asUser = (
    session: Session,
    method: string,
    path: string,
    body?: object,
    headers = {},
  ) =>
    call(path, {
      method,
      headers: {
        authorization: `Bearer ${session.token}`,
        ...(body && { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body && JSON.stringify(body),
    });
  const json = async (response: Promise<Response>, status = 200) => {
    const res = await response;
    const text = await res.text();
    if (res.status !== status) throw new Error(`${res.status}: ${text}`);
    return text ? JSON.parse(text) : undefined;
  };

  const signIn = async (siteId: number): Promise<Session> => {
    const { token } = await json(
      call('/security/web/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ siteToken: `site-${siteId}` }),
      }),
    );
    const claims = JSON.parse(
      Buffer.from(token.split('.')[1], 'base64url').toString(),
    );
    return { siteId, token, userId: claims.id };
  };
  const enable = async (session: Session) => {
    await json(asUser(session, 'POST', '/mcp-admin/visit'));
    return json(
      asUser(session, 'POST', '/mcp-admin/enable', { acceptedWarning: true }),
    );
  };
  const disable = (session: Session) =>
    json(asUser(session, 'POST', '/mcp-admin/disable'));

  const resource = `${api}/mcp`;
  const authorize = (extra: Params = {}, proof = pkce()) =>
    call(
      '/oauth/authorize?' +
        defined({
          ...CLAUDE,
          response_type: 'code',
          code_challenge: proof.challenge,
          code_challenge_method: 'S256',
          state: 'st',
          resource,
          scope: 'mcp offline_access',
          ...extra,
        }),
    );
  /** Jeton scellé reçu par la page d'accord. */
  const requestOf = (res: Response) => {
    const location = res.headers.get('location') ?? '';
    if (!location.startsWith(`${origin}/#/connect?request=`)) {
      throw new Error(`Not a consent page: ${res.status} ${location}`);
    }
    return location.split('request=')[1];
  };
  const decide = (
    session: Session,
    decision: 'describe' | 'approve' | 'deny',
    request: string,
    headers = {},
  ) =>
    asUser(
      session,
      'POST',
      `/mcp-admin/oauth/requests/${decision}`,
      { request },
      headers,
    );
  const code = async (session: Session, extra: Params = {}) => {
    const proof = pkce();
    const request = requestOf(await authorize(extra, proof));
    const { redirectTo } = await json(decide(session, 'approve', request));
    const back = new URL(redirectTo);
    return { back, code: back.searchParams.get('code') ?? '', ...proof };
  };
  const exchange = (
    given: { code: string; verifier: string },
    extra: Params = {},
  ) =>
    form('/oauth/token', {
      grant_type: 'authorization_code',
      code: given.code,
      code_verifier: given.verifier,
      ...CLAUDE,
      resource,
      ...extra,
    });
  const connect = async (session: Session): Promise<Tokens> =>
    json(exchange(await code(session)));
  const refresh = (token: string, extra: Params = {}) =>
    form('/oauth/token', {
      grant_type: 'refresh_token',
      refresh_token: token,
      client_id: CLAUDE.client_id,
      resource,
      ...extra,
    });

  let calls = 0;
  const rpc = (
    token: string | undefined,
    method: string,
    params: Record<string, unknown> = {},
    headers: Record<string, string> = {},
  ) =>
    call('/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...(params.name ? { 'mcp-name': String(params.name) } : {}),
        ...(token && { authorization: `Bearer ${token}` }),
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: ++calls,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'x', version: '1' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    });
  const mcp = (
    token?: string,
    name = 'list_chronicles',
    args: Record<string, unknown> = {},
  ) => rpc(token, 'tools/call', { name, arguments: args });

  return {
    app,
    module,
    db,
    site,
    professional,
    documents,
    fetched,
    origin,
    api,
    resource,
    issuer: api,
    call,
    form,
    json,
    asUser,
    signIn,
    enable,
    disable,
    authorize,
    requestOf,
    decide,
    code,
    exchange,
    connect,
    refresh,
    rpc,
    mcp,
    async stop() {
      http.closeAllConnections();
      await new Promise((resolve) => http.close(resolve));
      await app.close();
      site.mockRestore();
      process.env = originalEnv;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function createSchema(env: NodeJS.ProcessEnv, schema: string) {
  if (env.DB_NAME !== 'actograph_ci' || env.DB_HOST !== '127.0.0.1') {
    throw new Error('Tests require the local actograph_ci database');
  }
  const admin = await new DataSource({
    type: 'postgres',
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    username: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
  }).initialize();
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
  } finally {
    await admin.destroy();
  }
}
