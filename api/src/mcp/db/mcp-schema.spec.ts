import 'reflect-metadata';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import type { McpHarness } from '../test/mcp-harness';

/** Une ligne dans chaque table MCP et OAuth. */
const rows = (userId: number, tag: string): Record<string, object> => ({
  mcp_settings: { userId, enabled: true, epoch: 1 },
  mcp_desktop_keys: { userId, hash: 'k' + tag, epoch: 1, createdAt: 1 },
  mcp_interventions: {
    userId,
    observationId: 999,
    door: 'desktop',
    clientName: 'Claude',
    tool: 'add_readings',
    kind: 'modify',
    summary: '2 readings',
    requestId: 'r1',
    createdAt: 1_798_000_000_123,
  },
  mcp_project_interventions: {
    userId,
    projectId: 1,
    name: tag,
    door: 'desktop',
    clientName: 'Test',
    tool: 'edit_project',
    kind: 'create',
    summary: 'Created',
    snapshot: 'x',
    createdAt: 1,
  },
  mcp_confirmations: {
    hash: 'c' + tag,
    userId,
    epoch: 1,
    clientId: 'c',
    tool: 't',
    targetsHash: 'h',
    expiresAt: 1,
  },
  mcp_files: {
    id: 'f' + tag,
    userId,
    name: 'a.csv',
    mime: 'text/csv',
    bytes: '',
    size: 0,
    expiresAt: 1,
  },
  oauth_grants: {
    userId,
    epoch: 1,
    clientId: 'c',
    clientOrigin: 'recognized',
    clientName: 'Claude',
    redirectUri: 'https://x.invalid',
    scope: 's',
    resource: 'r',
    codeHash: 'h' + tag,
    codeChallenge: 'c',
    codeExpiresAt: 1,
    createdAt: 1,
    expiresAt: 1,
  },
  oauth_tokens: {
    hash: 't' + tag,
    kind: 'refresh',
    expiresAt: 1,
  },
  oauth_used_requests: { hash: 'u' + tag, userId, expiresAt: 1 },
});

describe('MCP schema', () => {
  const originalEnv = process.env;
  let harness: McpHarness;
  let db: DataSource;

  beforeAll(async () => {
    // Les types de colonnes dépendent du mode : celui du bureau, sur SQLite.
    process.env = { ...originalEnv };
    if (process.env.ACTOGRAPH_PG_TEST !== '1') {
      process.env.DEV_ELECTRON = 'true';
    }
    const { startMcpHarness } = await import('../test/mcp-harness');
    harness = await startMcpHarness();
    db = harness.db;
  });
  afterAll(async () => {
    await harness?.stop();
    process.env = originalEnv;
  });

  const insert = async (userId: number, tag: string) => {
    // PostgreSQL attribue lui-même l'identifiant de l'autorisation.
    let grantId: number | undefined;
    for (const [table, row] of Object.entries(rows(userId, tag))) {
      const { identifiers } = await db.manager.insert(
        table,
        table === 'oauth_tokens' ? { ...row, grantId } : row,
      );
      if (table === 'oauth_grants') grantId = identifiers[0].id;
    }
  };
  const counts = () =>
    Promise.all(
      Object.keys(rows(0, '')).map((table) => db.manager.count(table)),
    );

  it('is created by the migrations exactly as the entities describe it', async () => {
    // PostgreSQL : contrôlé par test/web/postgres.cjs dans le schéma public.
    // TypeORM ne compare pas un schéma créé après sa connexion.
    if (db.options.type === 'postgres') return;
    const { upQueries } = await db.driver.createSchemaBuilder().log();
    expect(
      upQueries.map(({ query }) => query).filter((q) => /mcp_|oauth_/.test(q)),
    ).toEqual([]);
  });

  it('covers every MCP and OAuth table of the application', () => {
    expect(
      db.entityMetadatas
        .map(({ tableName }) => tableName)
        .filter((name) => /^(mcp|oauth)_/.test(name))
        .sort(),
    ).toEqual(Object.keys(rows(0, '')).sort());
  });

  it('erases every row with its user and only those', async () => {
    const { alice, bob } = harness.users;
    await insert(alice, 'a');
    await insert(bob, 'b');
    expect(await counts()).toEqual(Array(9).fill(2));
    const [intervention] = await db.manager.find<any>('mcp_interventions');
    expect(intervention.createdAt).toBe(1_798_000_000_123);
    expect(intervention).toMatchObject({ status: 'done', pinned: false });

    await db.query(`DELETE FROM users WHERE id = ${alice}`);
    expect(await counts()).toEqual(Array(9).fill(1));
  });

  it('refuses the same request id twice for one user, not a missing one', async () => {
    const row: any = rows(harness.users.bob, 'b').mcp_interventions;
    await expect(
      db.manager.insert('mcp_interventions', { ...row }),
    ).rejects.toThrow(/unique/i);
    for (let n = 0; n < 2; n++) {
      await db.manager.insert('mcp_interventions', { ...row, requestId: null });
    }
  });

  it('ties each file to its connection, and can go back', async () => {
    const postgres = db.options.type === 'postgres';
    const { AllMigrations } = await import('../../database/all-migrations');
    const { WebMigrations } = await import('../../../migrations/postgres');
    const last = (postgres ? WebMigrations : AllMigrations).find(({ name }) =>
      name.endsWith('McpFileLink1798150000000'),
    );
    if (!last) throw new Error('No migration');
    const migration = new last();
    expect(last.name).toMatch(/McpFileLink1798150000000$/);
    const columns = async () => {
      const [file] = await db.query('SELECT * FROM mcp_files');
      return Object.keys(file);
    };
    // Une ligne d'avant garde son contenu dans les deux sens, sans connexion.
    expect(await columns()).toContain('grantId');
    const runner = db.createQueryRunner();
    try {
      await migration.down(runner);
      expect(await columns()).not.toContain('grantId');
      await migration.up(runner);
    } finally {
      await runner.release();
    }
    const files = await db.manager.find<any>('mcp_files');
    expect(files).toMatchObject([{ name: 'a.csv', grantId: null }]);
  });

  it('rolls back project history without affecting existing chronicle changes', async () => {
    const { AddMcpProjectHistory1798155000000 } = await import(
      '../../../migrations/1798155000000-add-mcp-project-history'
    );
    const migration = new AddMcpProjectHistory1798155000000();
    const before = await db.manager.count('mcp_interventions');
    const runner = db.createQueryRunner();
    try {
      await migration.down(runner);
      expect(await runner.hasTable('mcp_project_interventions')).toBe(false);
      await migration.up(runner);
      expect(await db.manager.count('mcp_interventions')).toBe(before);
    } finally {
      await runner.release();
    }
  });

  it('opens with the migration list of the previous version', async () => {
    if (db.options.type === 'postgres') return;
    const { AllMigrations } = await import('../../database/all-migrations');
    const previous = AllMigrations.filter(({ name }) => !/^AddMcp/.test(name));
    expect(previous).toHaveLength(AllMigrations.length - 5);
    const dir = mkdtempSync(join(tmpdir(), 'actograph-mcp-'));
    try {
      const database = join(dir, 'newer.db');
      writeFileSync(
        database,
        (db.driver as any).databaseConnection.serialize(),
      );
      const older = await new DataSource({
        type: 'better-sqlite3',
        database,
        migrations: previous,
      }).initialize();
      try {
        expect(await older.runMigrations()).toEqual([]);
        expect(await older.query('SELECT count(*) AS n FROM users')).toEqual([
          { n: 1 },
        ]);
      } finally {
        await older.destroy();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
