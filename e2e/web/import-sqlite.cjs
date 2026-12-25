'use strict';

// Same steps as scripts/web/import-sqlite.sh, from the current sources: every
// PostgreSQL migration is registered, and only the first one may be applied
// before the transfer. Needs the empty database actograph_transfer.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { createRequire } = require('node:module');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const api = resolve(__dirname, '../../api');
process.chdir(api);
const fromApi = createRequire(join(api, 'package.json'));
fromApi('ts-node/register/transpile-only');
fromApi('tsconfig-paths/register');

assert.equal(process.env.ACTOGRAPH_PG_TEST, '1');
assert.equal(process.env.DB_HOST, '127.0.0.1');
process.env.DB_NAME = 'actograph_transfer';

async function makeSource(path) {
  const { DataSource } = fromApi('typeorm');
  const { AllMigrations } = fromApi('./src/database/all-migrations');
  const { WebSessions1797500000000 } = fromApi(
    './migrations/web/1797500000000-web-sessions',
  );
  // The last revision that ran the web on SQLite.
  const legacy = AllMigrations.filter(
    ({ name }) => Number(name.slice(-13)) <= 1792600000000,
  );
  const source = new DataSource({
    type: 'better-sqlite3',
    database: path,
    migrationsTableName: 'migrations_typeorm',
    migrations: [...legacy, WebSessions1797500000000],
  });
  await source.initialize();
  await source.runMigrations();
  await source.destroy();
}

function run(args, expected) {
  const { DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD } = process.env;
  const result = spawnSync(
    process.execPath,
    [
      ...['-r', 'ts-node/register/transpile-only', '-r', 'tsconfig-paths/register'],
      'scripts/migrate-web-sqlite.cjs',
      ...args,
    ],
    {
      encoding: 'utf8',
      timeout: 60000,
      env: {
        ...process.env,
        PGHOST: DB_HOST,
        PGPORT: DB_PORT,
        PGUSER: DB_USERNAME,
        PGPASSWORD: DB_PASSWORD,
      },
    },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, expected);
}

async function main() {
  const folder = mkdtempSync(join(tmpdir(), 'actograph-transfer-'));
  try {
    const source = join(folder, 'web.db');
    await makeSource(source);
    const transfer = ['--source', source, '--target-database', 'actograph_transfer'];
    // The operator runs the whole script twice.
    for (const [mode, expected] of [
      ['--dry-run', /Simulation terminée/],
      ['--apply', /Transfert validé/],
    ]) {
      run(['--init-target', '.'], /Schéma initial/);
      run([...transfer, mode], expected);
    }
    // What the API does when it starts.
    const { default: db } = fromApi('./config/migrations.config');
    const { WebMigrations } = fromApi('./migrations/postgres');
    await db.initialize();
    try {
      assert.equal((await db.runMigrations()).length, WebMigrations.length - 1);
    } finally {
      await db.destroy();
    }
    console.log('SQLite web channel transferred with the current migrations.');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
