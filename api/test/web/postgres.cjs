'use strict';

const assert = require('node:assert/strict');
const { readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { DataSource } = require('typeorm');
require('ts-node/register/transpile-only');
require('tsconfig-paths/register');

const { env } = process;
assert.equal(env.ACTOGRAPH_PG_TEST, '1');
assert.equal(env.DB_HOST, '127.0.0.1');
assert.equal(env.DB_NAME, 'actograph_ci');
assert.equal(env.NODE_ENV, 'test');
const { default: db } = require('../../config/migrations.config');
const { WebMigrations } = require('../../migrations/postgres');

// Les index de recherche par propriétaire et les contrôles métier SQL sont
// propres au web. Les entités TypeORM sont aussi utilisées par SQLite.
const expectedDiff = [
  'DROP INDEX "public"."observations_owner"',
  'DROP INDEX "public"."protocols_owner"',
  'DROP INDEX "public"."licenses_owner"',
  'DROP INDEX "public"."readings_chronology"',
  'ALTER TABLE "readings" DROP CONSTRAINT "readings_type_check"',
  'ALTER TABLE "observations" DROP CONSTRAINT "observations_type_check"',
  'ALTER TABLE "observations" DROP CONSTRAINT "observations_mode_check"',
  'ALTER TABLE "users" DROP CONSTRAINT "users_roles_check"',
  'ALTER TABLE "licenses" DROP CONSTRAINT "licenses_type_check"',
  'ALTER TABLE "licenses" DROP CONSTRAINT "licenses_dateMode_check"',
];

async function main() {
  const files = readdirSync(resolve(__dirname, '../../migrations/postgres'))
    .filter((name) => name.endsWith('.ts') && name !== 'index.ts')
    .sort();
  const timestamps = WebMigrations.map((migration) =>
    migration.name.slice(-13),
  );
  assert.deepEqual(
    timestamps,
    files.map((name) => name.match(/^(\d{13})-/)?.[1]),
  );
  assert.equal(new Set(timestamps).size, timestamps.length);
  assert.equal(db.options.type, 'postgres');
  assert.equal(db.options.synchronize, false);
  assert.equal(db.options.migrationsRun, false);

  // L'importeur historique attend la première version du schéma PostgreSQL.
  // Les migrations suivantes doivent conserver les données reprises.
  const baseline = new DataSource({
    ...db.options,
    migrations: [WebMigrations[0]],
  });
  await baseline.initialize();
  try {
    const [server] = await baseline.query('SHOW server_version_num');
    assert.match(server.server_version_num, /^18[0-9]{4}$/);
    assert.equal((await baseline.runMigrations()).length, 1);
  } finally {
    await baseline.destroy();
  }
  require('node:child_process').execFileSync(
    process.execPath,
    ['scripts/migrate-web-sqlite.test.cjs'],
    { stdio: 'inherit' },
  );

  await db.initialize();
  try {
    const changes = await db.runMigrations();
    assert.equal(changes.length, WebMigrations.length - 1);
    assert.deepEqual(await db.runMigrations(), []);
    assert.equal(await db.showMigrations(), false);
    assert.deepEqual(
      await db.query(`SELECT o.name, u.firstname, COUNT(r.id)::integer AS readings
        FROM observations o JOIN users u ON u.id = o."userId"
        JOIN readings r ON r."observationId" = o.id WHERE o.id = 32
        GROUP BY o.name, u.firstname`),
      [{ name: "Chronique d'essai", firstname: 'Élève témoin', readings: 205 }],
    );
    await db.undoLastMigration();
    assert.deepEqual(
      await db.query(
        "SELECT to_regclass('projects') AS projects, to_regclass('project_members') AS members",
      ),
      [{ projects: null, members: null }],
    );
    assert.deepEqual(
      await db.query(
        'SELECT count(*)::integer AS n FROM readings WHERE "observationId"=32',
      ),
      [{ n: 205 }],
    );
    assert.equal((await db.runMigrations()).length, 1);
    const diff = await db.driver.createSchemaBuilder().log();
    assert.deepEqual(
      diff.upQueries.map(({ query }) => query).sort(),
      expectedDiff.sort(),
    );
    console.log(
      'PostgreSQL migrations, data preservation and schema checks passed.',
    );
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
