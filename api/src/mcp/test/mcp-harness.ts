/**
 * Banc d'essai des outils MCP, partagé par toutes les suites de `src/mcp`.
 *
 *   const h = await startMcpHarness();          // beforeAll ou beforeEach
 *   const id = await h.addChronicle('alice', { name: 'Marche', readings: [...] });
 *   const result = await h.callTool(h.context('alice'), 'list_chronicles', {});
 *   await h.stop();                             // toujours, même après un échec
 *
 * - `h.db` : SQLite en mémoire, construite par les vraies migrations du bureau ;
 *   avec `ACTOGRAPH_PG_TEST=1`, un schéma neuf de la base PostgreSQL jetable
 *   `actograph_ci` (voir `e2e/web/postgres.sh`) et les migrations du web.
 * - `h.module` : le vrai `McpModule` ; `h.module.get(McpDb)` rend ses services.
 * - `h.users` : deux comptes, `alice` et `bob`. Aucune ligne MCP au départ :
 *   `h.enable('alice')` active la fonction et rend l'epoch.
 * - `h.context(user, { door: 'web', … })` : ce que la porte aurait établi,
 *   compte professionnel sauf `access: 'student'`.
 * - `h.callTool(ctx, nom, arguments, options)` : passe par HTTP, l'adaptateur
 *   Node et le SDK réels, dans la version `era` du protocole. Le SDK installé ne
 *   contient pas de client : les demandes JSON-RPC sont écrites ici.
 * - `h.rpc(...)` : la même chose pour toute autre méthode, réponse brute.
 *
 * Jest tourne en mode web (`isWebMode()` vaut vrai) sauf si la suite pose
 * `process.env.DEV_ELECTRON` avant d'importer ce fichier.
 */
import 'reflect-metadata';
import { ObservationModeEnum, ReadingTypeEnum } from '@actograph/core';
import { Global, Module } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DataSource } from 'typeorm';
import { WebMigrations } from '../../../migrations/postgres';
import { ActivityGraph } from '../../core/observations/entities/activity-graph.entity';
import { Observation } from '../../core/observations/entities/observation.entity';
import { Protocol } from '../../core/observations/entities/protocol.entity';
import { Reading } from '../../core/observations/entities/reading.entity';
import { User } from '../../core/users/entities/user.entity';
import { AllEntities } from '../../database/all-entities';
import { AllMigrations } from '../../database/all-migrations';
import { McpContext, toUserId, UserId } from '../contracts/context';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { McpModule } from '../mcp.module';
import { McpServerFactory } from '../server/mcp-server';

export const usePostgres = process.env.ACTOGRAPH_PG_TEST === '1';

export type Era = '2025-11-25' | '2026-07-28';
export const ERAS: Era[] = ['2025-11-25', '2026-07-28'];
export type TestUser = 'alice' | 'bob';

export interface ChronicleSeed {
  name: string;
  mode?: ObservationModeEnum;
  meta?: Record<string, unknown>;
  description?: string;
  /** Éléments du protocole ; par défaut, un protocole vide. */
  items?: unknown[];
  readings?: Array<{
    name?: string;
    type?: ReadingTypeEnum;
    dateTime: string;
    description?: string;
    sortOrder?: number;
  }>;
}

export interface ToolResult {
  isError?: boolean;
  content: Array<{ type: string; text?: string; data?: string }>;
  structuredContent?: any;
}

export interface CallOptions {
  era?: Era;
  /** Capacités annoncées par le client (2026-07-28). */
  capabilities?: Record<string, unknown>;
}

export interface McpHarness {
  db: DataSource;
  module: TestingModule;
  users: Record<TestUser, UserId>;
  context(user: TestUser, overrides?: Partial<McpContext>): McpContext;
  enable(user: TestUser): Promise<number>;
  addChronicle(user: TestUser, seed: ChronicleSeed): Promise<number>;
  callTool(
    ctx: McpContext,
    name: string,
    args?: Record<string, unknown>,
    options?: CallOptions,
  ): Promise<ToolResult>;
  rpc(
    ctx: McpContext,
    method: string,
    params?: Record<string, unknown>,
    options?: CallOptions,
  ): Promise<{ status: number; type: string | null; body: any }>;
  stop(): Promise<void>;
}

async function openDatabase(): Promise<DataSource> {
  if (!usePostgres) {
    return new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: AllEntities,
      migrations: AllMigrations,
      migrationsRun: true,
    }).initialize();
  }
  const { env } = process;
  if (env.DB_NAME !== 'actograph_ci' || env.DB_HOST !== '127.0.0.1') {
    throw new Error('Tests require the local actograph_ci database');
  }
  const schema = 'mcp_' + randomUUID().replace(/-/g, '');
  const db = await new DataSource({
    type: 'postgres',
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    username: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    extra: { options: `-c search_path=${schema}` },
    entities: AllEntities,
    migrations: WebMigrations,
  }).initialize();
  await db.query(`CREATE SCHEMA "${schema}"`);
  await db.runMigrations();
  return db;
}

export async function startMcpHarness(): Promise<McpHarness> {
  const db = await openDatabase();

  @Global()
  @Module({
    providers: [{ provide: getDataSourceToken(), useValue: db }],
    exports: [getDataSourceToken()],
  })
  class DatabaseModule {}
  const module = await Test.createTestingModule({
    imports: [DatabaseModule, McpModule],
  }).compile();
  await module.init();
  const factory = module.get(McpServerFactory);

  const [alice, bob] = await db.manager.save([
    new User({ firstname: 'Alice' }),
    new User({ firstname: 'Bob' }),
  ]);
  const users = { alice: toUserId(alice.id), bob: toUserId(bob.id) };

  // Le contexte d'un appel est rangé sous un numéro, jamais dans la demande :
  // comme en production, l'IA n'a aucun moyen de l'écrire elle-même.
  const contexts = new Map<string, McpContext>();
  let calls = 0;
  const http = createServer((req, res) => {
    const ctx = contexts.get(String(req.headers['x-test-call']));
    if (!ctx) {
      res.writeHead(401).end();
      return;
    }
    factory.handle(req, res, ctx).catch((error) => {
      if (!res.headersSent) res.writeHead(500);
      res.end(String(error));
    });
  });
  // Par défaut Node ferme une connexion inactive après 5 s, au moment même où
  // `fetch` la reprend après un test long : « fetch failed » au hasard.
  http.keepAliveTimeout = 60_000;
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;

  const rpc: McpHarness['rpc'] = async (
    ctx,
    method,
    params = {},
    { era = '2026-07-28', capabilities = {} } = {},
  ) => {
    const call = String(++calls);
    contexts.set(call, ctx);
    const modern = era === '2026-07-28';
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': era,
          'x-test-call': call,
          ...(modern && { 'mcp-method': method }),
          ...(modern && params.name ? { 'mcp-name': String(params.name) } : {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: calls,
          method,
          params: modern
            ? {
                ...params,
                _meta: {
                  'io.modelcontextprotocol/protocolVersion': era,
                  'io.modelcontextprotocol/clientInfo': {
                    name: 'harness',
                    version: '1',
                  },
                  'io.modelcontextprotocol/clientCapabilities': capabilities,
                },
              }
            : params,
        }),
      });
      const text = await response.text();
      const type = response.headers.get('content-type');
      return {
        status: response.status,
        type,
        body: type?.startsWith('application/json') ? JSON.parse(text) : text,
      };
    } finally {
      contexts.delete(call);
    }
  };

  return {
    db,
    module,
    users,
    rpc,
    context: (user, overrides) => ({
      userId: users[user],
      door: 'desktop',
      clientId: 'test-client',
      clientName: 'Test client',
      epoch: 1,
      access: 'professional',
      canElicit: false,
      ...overrides,
    }),
    async enable(user) {
      const current = await db.manager.findOneBy(McpSettings, {
        userId: users[user],
      });
      const epoch = (current?.epoch ?? 0) + 1;
      await db.manager.save(McpSettings, {
        userId: users[user],
        enabled: true,
        epoch,
        enabledAt: Date.now(),
      });
      return epoch;
    },
    async addChronicle(user, { readings = [], items = [], ...seed }) {
      const owner = { id: users[user] };
      const observation = await db.manager.save(
        db.manager.create(Observation, {
          mode: ObservationModeEnum.Calendar,
          ...seed,
          user: owner,
        }),
      );
      const parent = { observation: { id: observation.id } };
      await db.manager.save(
        db.manager.create(Protocol, {
          ...parent,
          user: owner,
          items: JSON.stringify(items),
        }),
      );
      await db.manager.save(db.manager.create(ActivityGraph, parent));
      await db.manager.save(
        readings.map((reading, index) =>
          db.manager.create(Reading, {
            type: ReadingTypeEnum.DATA,
            sortOrder: index,
            ...reading,
            ...parent,
            dateTime: new Date(reading.dateTime),
          }),
        ),
      );
      return observation.id;
    },
    async callTool(ctx, name, args = {}, options) {
      const { status, body } = await rpc(
        ctx,
        'tools/call',
        { name, arguments: args },
        options,
      );
      if (!body?.result) {
        throw new Error(`MCP ${status}: ${JSON.stringify(body)}`);
      }
      return body.result;
    },
    async stop() {
      http.closeAllConnections();
      await new Promise((resolve) => http.close(resolve));
      await module.close();
      if (db.isInitialized) await db.destroy();
    },
  };
}
