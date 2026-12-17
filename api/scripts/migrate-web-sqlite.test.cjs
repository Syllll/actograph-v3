'use strict';

// Run against an already-migrated, empty, disposable PostgreSQL 16 database.
// This integration test leaves its synthetic data in that database after success.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const Database = require('better-sqlite3');
const { Client } = require('pg');

async function makeSource(path, snapshot, web) {
  require('ts-node').register({
    project: join(__dirname, '../tsconfig.json'),
    transpileOnly: true,
  });
  const { DataSource } = require('typeorm');
  const { AllMigrations } = require('../src/database/all-migrations.ts');
  const {
    WebSessions1797500000000,
  } = require('../migrations/web/1797500000000-web-sessions.ts');
  // Le transfert supporte la dernière révision SQLite web. Les migrations
  // bureau ajoutées ensuite ne doivent pas changer la source de référence.
  const legacy = AllMigrations.filter(
    (migration) => Number(migration.name.slice(-13)) <= 1792600000000,
  );
  const source = new DataSource({
    type: 'better-sqlite3',
    database: path,
    migrationsTableName: 'migrations_typeorm',
    migrations: web ? [...legacy, WebSessions1797500000000] : AllMigrations,
  });
  await source.initialize();
  try {
    await source.runMigrations();
  } finally {
    await source.destroy();
  }
  if (!web) return;

  const db = new Database(path, { fileMustExist: true });
  try {
    db.pragma('journal_mode = WAL');
    db.exec(`
      INSERT INTO "user-jwt"(id, username, password, activated) VALUES
        (8, 'web-10000000-0000-4000-a000-000000000001', '!${'a'.repeat(
          64,
        )}', 1);
      INSERT INTO users(id, firstname, preferDarkTheme, userJwtId) VALUES (19, 'Élève témoin', 0, 8);
      INSERT INTO web_identities VALUES (19, 9007199254740991, 1797510000123);
      INSERT INTO web_sessions VALUES ('ancienne-session-synthetique', 19, 1797510000987);
      INSERT INTO licenses(id, type, dateMode, startDate, actographWebsiteId, userId) VALUES
        (22, 'Student', 'Date', '2026-12-17', 120, 19);
      INSERT INTO observations(id, name, userId, mode, videoPath, meta, deletedAt) VALUES
        (32, 'Chronique d''essai', 19, 'calendar', 'cours.mp4', '{"uiScale":1.25}', '2026-12-17 01:02:03.421');
      INSERT INTO protocols(id, name, userId, observationId, items) VALUES
        (41, 'Protocole', 19, 32, '[{"name":"Début"}]');
      INSERT INTO "activity-graphs"(id, name, observationId) VALUES (51, 'Graphe', 32);
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<205)
      INSERT INTO readings(id, name, observationId, dateTime, tempId, sortOrder)
        SELECT i+70, 'Relevé '||i, 32, '2026-12-17 06:12:34.654321', 's'||i, 9007199254740991-i FROM n;
      INSERT INTO readings(id, observationId, dateTime) VALUES (999, 32, '2026-12-17 06:12:34');
      DELETE FROM readings WHERE id = 999;
    `);
    await db.backup(snapshot);
  } finally {
    db.close();
  }
}

function changeSource(source, destination, sql) {
  fs.copyFileSync(source, destination);
  fs.chmodSync(destination, 0o600);
  const db = new Database(destination, { fileMustExist: true });
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}

function runImport(source, mode, expectation) {
  const result = spawnSync(
    process.execPath,
    [
      join(__dirname, 'migrate-web-sqlite.cjs'),
      '--source',
      source,
      '--target-database',
      process.env.DB_NAME,
      mode,
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        PGHOST: process.env.DB_HOST,
        PGPORT: process.env.DB_PORT,
        PGUSER: process.env.DB_USERNAME,
        PGPASSWORD: process.env.DB_PASSWORD,
      },
      timeout: 60000,
    },
  );
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    expectation.status,
    result.stderr || result.stdout,
  );
  assert.match(result.stdout + result.stderr, expectation.message);
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /Élève témoin|ancienne-session-synthetique/,
  );
}

async function pgState(client) {
  const {
    rows: [counts],
  } = await client.query(`SELECT
    (SELECT count(*) FROM "user-jwt") AS credentials,
    (SELECT count(*) FROM users) AS profiles,
    (SELECT count(*) FROM web_identities) AS identities,
    (SELECT count(*) FROM web_sessions) AS sessions,
    (SELECT count(*) FROM licenses) AS licenses,
    (SELECT count(*) FROM observations) AS observations,
    (SELECT count(*) FROM protocols) AS protocols,
    (SELECT count(*) FROM "activity-graphs") AS graphs,
    (SELECT count(*) FROM readings) AS readings`);
  const {
    rows: [sequence],
  } = await client.query('SELECT last_value, is_called FROM readings_id_seq');
  const {
    rows: [usersSequence],
  } = await client.query('SELECT last_value, is_called FROM users_id_seq');
  return { counts, sequence, usersSequence };
}

async function main() {
  assert.equal(
    process.env.ACTOGRAPH_PG_TEST,
    '1',
    'Activer explicitement le test pour une base jetable.',
  );
  assert.equal(process.env.DB_HOST, '127.0.0.1');
  assert.equal(process.env.DB_NAME, 'actograph_ci');
  for (const variable of [
    'DB_HOST',
    'DB_PORT',
    'DB_NAME',
    'DB_USERNAME',
    'DB_PASSWORD',
  ])
    assert.ok(process.env[variable], variable);
  const dir = fs.mkdtempSync(join(tmpdir(), 'actograph-import-test-'));
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  try {
    await client.connect();
    const before = await pgState(client);
    assert.ok(
      Object.values(before.counts).every((count) => count === '0'),
      'La base de test doit être vide.',
    );
    const snapshot = join(dir, 'snapshot.db');
    const desktop = join(dir, 'desktop.db');
    await makeSource(join(dir, 'web.db'), snapshot, true);
    await makeSource(desktop, undefined, false);
    const contents = fs.readFileSync(snapshot);
    fs.chmodSync(snapshot, 0o400);
    runImport(desktop, '--dry-run', {
      status: 1,
      message: /bases bureau sont refusées/,
    });
    const mixed = join(dir, 'mixed.db');
    changeSource(
      snapshot,
      mixed,
      "INSERT INTO users (id, firstname) VALUES (117, 'Compte local synthétique')",
    );
    runImport(mixed, '--apply', {
      status: 1,
      message: /profil sans compte et identité web/,
    });
    runImport(snapshot, '--dry-run', {
      status: 0,
      message: /Simulation terminée/,
    });
    assert.deepEqual(await pgState(client), before);

    const badLink = join(dir, 'bad-link.db');
    changeSource(
      snapshot,
      badLink,
      'PRAGMA foreign_keys = OFF; UPDATE readings SET observationId = 123456 WHERE id = 71',
    );
    runImport(badLink, '--apply', {
      status: 1,
      message: /références invalides/,
    });

    const badReading = join(dir, 'bad-reading.db');
    changeSource(
      snapshot,
      badReading,
      'UPDATE readings SET sortOrder = 9007199254740992 WHERE id = 275',
    );
    runImport(badReading, '--apply', {
      status: 1,
      message: /readings\.sortOrder/,
    });
    assert.deepEqual(await pgState(client), before);

    // Force un échec après les comparaisons et les premiers redémarrages de séquences.
    const badSequence = join(dir, 'bad-sequence.db');
    changeSource(
      snapshot,
      badSequence,
      "UPDATE sqlite_sequence SET seq = 2147483647 WHERE name = 'readings'",
    );
    runImport(badSequence, '--apply', {
      status: 1,
      message: /séquence.*épuisée/i,
    });
    assert.deepEqual(await pgState(client), before);

    runImport(snapshot, '--apply', { status: 0, message: /Transfert validé/ });
    const after = await pgState(client);
    assert.deepEqual(after, {
      counts: {
        credentials: '1',
        profiles: '1',
        identities: '1',
        sessions: '0',
        licenses: '1',
        observations: '1',
        protocols: '1',
        graphs: '1',
        readings: '205',
      },
      sequence: { last_value: '1000', is_called: false },
      usersSequence: { last_value: '20', is_called: false },
    });
    const {
      rows: [example],
    } = await client.query(`SELECT u.firstname, u."preferDarkTheme", w."siteId", r."sortOrder",
      to_char(r."dateTime", 'YYYY-MM-DD HH24:MI:SS.US') AS time,
      to_char(o."deletedAt", 'YYYY-MM-DD HH24:MI:SS.US') AS deletion, o.meta, p.items
      FROM web_identities w JOIN users u ON u.id = w."userId"
      JOIN observations o ON o."userId" = u.id JOIN protocols p ON p."observationId" = o.id
      JOIN readings r ON r."observationId" = o.id WHERE r.id = 71`);
    assert.deepEqual(example, {
      firstname: 'Élève témoin',
      preferDarkTheme: false,
      siteId: '9007199254740991',
      sortOrder: '9007199254740990',
      time: '2026-12-17 06:12:34.654321',
      deletion: '2026-12-17 01:02:03.421000',
      meta: '{"uiScale":1.25}',
      items: '[{"name":"Début"}]',
    });
    runImport(snapshot, '--apply', {
      status: 1,
      message: /contient déjà des données/,
    });
    assert.deepEqual(await pgState(client), after);
    assert.deepEqual(fs.readFileSync(snapshot), contents);
    for (const suffix of ['-wal', '-shm', '-journal'])
      assert.ok(!fs.existsSync(snapshot + suffix));
    console.log(
      'Transfert SQLite web vers PostgreSQL vérifié sur les données synthétiques.',
    );
  } finally {
    await client.end();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
