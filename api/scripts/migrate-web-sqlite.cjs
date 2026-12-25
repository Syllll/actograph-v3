'use strict';

const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { parseArgs } = require('node:util');

const SQLITE_MIGRATIONS = [
  'Init1741279932330',
  'addLicense1742079939246',
  'dropTables1742245824090',
  'addObservationModule1742245965719',
  'addProtocolItems1742460309452',
  'newReadingFields1742551461889',
  'addIndexes1742551502761',
  'fix1742993904122',
  'addTempId1745247869971',
  'AddVideoPathAndModeToObservation1746000000000',
  'AddExampleKeyToObservation1783200000000',
  'AddMetaToObservation1784000000000',
  'AddReadingSortOrder1792600000000',
  'WebSessions1797500000000',
];
const PG_MIGRATION = 'WebPostgres1797510000000';
const MIGRATIONS = 'migrations_typeorm';
const SESSIONS = 'web_sessions';
const BATCH_SIZE = 200;
const MAX_INT = 2147483647n;
const MAX_SAFE_INT = BigInt(Number.MAX_SAFE_INTEGER);
const BASE =
  'id:int createdAt:timestamp updatedAt:timestamp deletedAt:timestamp?';

// Dependency order. Expressions describe persisted columns, including nullable columns.
const ENTITIES = {
  'user-jwt': `${BASE} username:varchar password:varchar activated:bool activationToken:varchar? forgetPasswordToken:varchar?`,
  users: `${BASE} firstname:varchar? lastname:varchar? resetPasswordOngoing:bool roles:text preferDarkTheme:bool userJwtId:int?`,
  web_identities: 'userId:int siteId:bigint lastLoginAt:bigint',
  licenses: `${BASE} type:text dateMode:text startDate:date endDate:date? duration:int? hasTimeLimit:bool renewable:bool? actographWebsiteId:int owner:text? enabled:bool userId:int?`,
  observations: `${BASE} name:varchar description:text? userId:int? type:text videoPath:text? mode:text? exampleKey:text? meta:text?`,
  protocols: `${BASE} name:text? description:text? observationId:int? userId:int? items:text`,
  'activity-graphs': `${BASE} name:text? description:text? observationId:int?`,
  readings: `${BASE} name:text? description:text? observationId:int? type:text dateTime:timestamp tempId:text? sortOrder:bigint?`,
};
const TABLES = Object.fromEntries(
  Object.entries({
    ...ENTITIES,
    [SESSIONS]: 'sid:text userId:int expiresAt:bigint',
    [MIGRATIONS]: 'id:int timestamp:bigint name:varchar',
  }).map(([table, schema]) => [
    table,
    schema.split(' ').map((definition) => {
      const [name, type] = definition.split(':');
      return {
        name,
        type: type.replace(/\?$/, ''),
        nullable: type.endsWith('?'),
      };
    }),
  ]),
);
const PG_TYPES = {
  int: 'integer',
  bigint: 'bigint',
  bool: 'boolean',
  text: 'text',
  varchar: 'character varying',
  date: 'date',
  timestamp: 'timestamp without time zone',
};
const USAGE =
  'Usage : node scripts/migrate-web-sqlite.cjs --source COPIE.db --target-database NOM --dry-run|--apply\n        node scripts/migrate-web-sqlite.cjs --init-target dist';

class MigrationError extends Error {}

function check(condition, message) {
  if (!condition) throw new MigrationError(message);
}

function quote(value) {
  return `"${value.replaceAll('"', '""')}"`;
}

function pgTable(table) {
  return `public.${quote(table)}`;
}

function sameSet(actual, expected) {
  const distinct = new Set(actual);
  return (
    actual.length === expected.length &&
    expected.every((value) => distinct.has(value))
  );
}

function snapshotState(path) {
  const stat = fs.statSync(path, { bigint: true });
  check(
    stat.isFile(),
    'La source doit être une copie SQLite dans un fichier ordinaire.',
  );
  for (const suffix of ['-wal', '-shm', '-journal']) {
    check(
      !fs.lstatSync(path + suffix, { throwIfNoEntry: false }),
      'La source possède un journal SQLite. Fournir une copie autonome créée par une sauvegarde SQLite.',
    );
  }
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

async function withSnapshot(source, operation) {
  const path = fs.realpathSync(source);
  const state = snapshotState(path);
  const dir = fs.mkdtempSync(join(tmpdir(), 'actograph-sqlite-import-'));
  try {
    const copy = join(dir, 'snapshot.db');
    // Une sauvegarde issue d'une base en mode WAL peut encore avoir cet en-tête.
    // Seule la copie privée peut recevoir les éventuels fichiers de travail SQLite.
    fs.copyFileSync(path, copy, fs.constants.COPYFILE_EXCL);
    check(
      snapshotState(path) === state,
      'La source SQLite a changé pendant la lecture.',
    );
    fs.chmodSync(copy, 0o600);
    const Database = require('better-sqlite3');
    const sqlite = new Database(copy, { readonly: true, fileMustExist: true });
    try {
      sqlite.pragma('query_only = ON');
      sqlite.pragma('trusted_schema = OFF');
      sqlite.defaultSafeIntegers();
      sqlite.exec('BEGIN');
      validateSource(sqlite);
      return await operation(sqlite);
    } finally {
      sqlite.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function validateSource(sqlite) {
  const tables = sqlite
    .prepare(
      `SELECT name FROM sqlite_schema
    WHERE type IN ('table', 'view', 'trigger') AND name NOT GLOB 'sqlite_*'`,
    )
    .pluck()
    .all();
  check(
    tables.includes('web_identities') && tables.includes(SESSIONS),
    'La source ne possède pas le schéma SQLite web. Les bases bureau sont refusées.',
  );
  check(
    sameSet(tables, Object.keys(TABLES)),
    'Les tables de la source SQLite web diffèrent du schéma attendu.',
  );
  for (const [table, columns] of Object.entries(TABLES)) {
    const names = sqlite
      .prepare(`SELECT name FROM pragma_table_info(?)`)
      .pluck()
      .all(table);
    check(
      sameSet(
        names,
        columns.map(({ name }) => name),
      ),
      `Colonnes SQLite inattendues pour ${table}.`,
    );
  }
  const migrations = sqlite
    .prepare(`SELECT name FROM ${MIGRATIONS} ORDER BY id`)
    .pluck()
    .all();
  check(
    migrations.join(',') === SQLITE_MIGRATIONS.join(','),
    'Historique des migrations SQLite web inattendu.',
  );
  check(
    sqlite.pragma('integrity_check', { simple: true }) === 'ok',
    'Intégrité de la copie SQLite invalide.',
  );
  check(
    !sqlite.prepare('PRAGMA foreign_key_check').get(),
    'La copie SQLite contient des références invalides.',
  );

  const account =
    sqlite.prepare(`SELECT j.username, j.password, j.activated, j.activationToken,
      j.forgetPasswordToken, w.userId, u.roles
    FROM "user-jwt" j LEFT JOIN users u ON u.userJwtId = j.id
    LEFT JOIN web_identities w ON w.userId = u.id`);
  for (const row of account.iterate()) {
    check(
      row.userId !== null &&
        row.roles === 'user' &&
        row.activated === 1n &&
        /^web-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(
          row.username,
        ) &&
        /^![0-9a-f]{64}$/.test(row.password) &&
        row.activationToken === null &&
        row.forgetPasswordToken === null,
      'La source contient un compte sans identité web valide ou doté d’identifiants locaux.',
    );
  }
  check(
    !sqlite
      .prepare(
        `SELECT 1 FROM users u
    LEFT JOIN web_identities w ON w.userId = u.id
    LEFT JOIN "user-jwt" j ON j.id = u.userJwtId
    WHERE w.userId IS NULL OR j.id IS NULL LIMIT 1`,
      )
      .get(),
    'La source contient un profil sans compte et identité web associés.',
  );
}

async function validateTarget(client, database) {
  const {
    rows: [server],
  } = await client.query(`SELECT current_database() AS database,
    current_setting('server_version_num')::integer AS version`);
  check(
    server.database === database &&
      server.version >= 180000 &&
      server.version < 190000,
    'Vérifier le nom de la base cible et utiliser PostgreSQL 18.',
  );

  // Sérialise le transfert et empêche les écritures concurrentes, y compris via l'API.
  const locked = [MIGRATIONS, ...Object.keys(ENTITIES), SESSIONS];
  await client.query(
    `LOCK TABLE ${locked.map(pgTable).join(', ')} IN SHARE ROW EXCLUSIVE MODE`,
  );
  const { rows: relations } =
    await client.query(`SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
  check(
    sameSet(
      relations.map(({ table_name }) => table_name),
      Object.keys(TABLES),
    ),
    'Les tables du schéma PostgreSQL public diffèrent du schéma web attendu.',
  );
  const { rows: columns } =
    await client.query(`SELECT table_name, column_name, data_type, is_nullable
    FROM information_schema.columns WHERE table_schema = 'public'`);
  for (const [table, schema] of Object.entries(TABLES)) {
    const actual = columns.filter(({ table_name }) => table_name === table);
    check(
      sameSet(
        actual.map(({ column_name }) => column_name),
        schema.map(({ name }) => name),
      ),
      `Colonnes PostgreSQL inattendues pour ${table}.`,
    );
    for (const { name, type, nullable } of schema) {
      const column = actual.find((field) => field.column_name === name);
      check(
        column.data_type === PG_TYPES[type] &&
          column.is_nullable === (nullable ? 'YES' : 'NO'),
        `Type ou nullabilité inattendus pour ${table}.${name}.`,
      );
    }
  }
  const { rows: migrations } = await client.query(
    `SELECT name, timestamp FROM ${pgTable(MIGRATIONS)}`,
  );
  check(
    migrations.length === 1 &&
      migrations[0].name === PG_MIGRATION &&
      migrations[0].timestamp === '1797510000000',
    'Appliquer uniquement les migrations PostgreSQL web avant le transfert.',
  );

  for (const table of [...Object.keys(ENTITIES), SESSIONS]) {
    const { rowCount } = await client.query(
      `SELECT 1 FROM ${pgTable(table)} LIMIT 1`,
    );
    check(
      rowCount === 0,
      `La table PostgreSQL ${table} contient déjà des données. Utiliser une base dédiée avec les migrations seules.`,
    );
  }
}

function calendarValue(value, type, message) {
  check(typeof value === 'string', message);
  const date = /^\d{4}-\d{2}-\d{2}$/;
  const timestamp =
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?Z?$/;
  const parts =
    type === 'date'
      ? date.test(value) && [value, value, '00:00:00']
      : timestamp.exec(value);
  check(parts && !parts[1].startsWith('0000-'), message);
  const [, day, time, fraction = ''] = parts;
  const milliseconds = Date.parse(`${day}T${time}Z`);
  check(
    Number.isFinite(milliseconds) &&
      new Date(milliseconds).toISOString().slice(0, 19) === `${day}T${time}`,
    message,
  );
  return type === 'date' ? day : `${day} ${time}.${fraction.padEnd(6, '0')}`;
}

function convert(value, { name, type, nullable }, table) {
  if (value === null && nullable) return null;
  const message = `Valeur incompatible avec PostgreSQL dans ${table}.${name}.`;
  if (type === 'date' || type === 'timestamp')
    return calendarValue(value, type, message);
  if (type === 'text' || type === 'varchar') {
    check(typeof value === 'string' && !value.includes('\0'), message);
    return value;
  }
  check(typeof value === 'bigint', message);
  if (type === 'bool') {
    check(value === 0n || value === 1n, message);
    return value === 0n ? 'false' : 'true';
  }
  const [minimum, maximum] =
    type === 'int' ? [-MAX_INT - 1n, MAX_INT] : [-MAX_SAFE_INT, MAX_SAFE_INT];
  check(value >= minimum && value <= maximum, message);
  if (name === 'id' || name === 'userId' || name === 'siteId')
    check(value > 0n, message);
  return value.toString();
}

function selectExpressions(columns) {
  return columns
    .map(({ name, type }) => {
      const column = quote(name);
      if (type === 'timestamp')
        return `to_char(${column}, 'YYYY-MM-DD HH24:MI:SS.US')`;
      if (type === 'date') return `to_char(${column}, 'YYYY-MM-DD')`;
      return `${column}::text`;
    })
    .join(', ');
}

function* sourceBatches(sqlite, table, columns) {
  const names = columns.map(({ name }) => quote(name));
  const ordered = sqlite
    .prepare(
      `SELECT ${names.join(', ')} FROM ${quote(table)} ORDER BY ${names[0]}`,
    )
    .raw();
  let batch = [];
  for (const row of ordered.iterate()) {
    batch.push(
      row.map((value, index) => convert(value, columns[index], table)),
    );
    if (batch.length === BATCH_SIZE) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length) yield batch;
}

async function insertRows(sqlite, client, table) {
  const columns = TABLES[table];
  const names = columns.map(({ name }) => quote(name));
  for (const batch of sourceBatches(sqlite, table, columns)) {
    const placeholders = batch.map(
      (row, i) =>
        `(${row.map((_, j) => `$${i * columns.length + j + 1}`).join(', ')})`,
    );
    await client.query(
      `INSERT INTO ${pgTable(table)} (${names.join(
        ', ',
      )}) VALUES ${placeholders.join(', ')}`,
      batch.flat(),
    );
  }
}

async function compareRows(sqlite, client, table) {
  const columns = TABLES[table];
  // Qualifier la colonne source pour ordonner sur l'entier, même si la
  // projection id::text porte le même nom. Les lots suivent l'ordre SQLite.
  const key = `source.${quote(columns[0].name)}`;
  const selection = `SELECT ${selectExpressions(columns)} FROM ${pgTable(
    table,
  )}`;
  let lastKey = '0';
  let count = 0;
  for (const batch of sourceBatches(sqlite, table, columns)) {
    const { rows } = await client.query({
      text: `${selection} AS source WHERE ${key} > $1 ORDER BY ${key} LIMIT ${BATCH_SIZE}`,
      values: [lastKey],
      rowMode: 'array',
    });
    check(
      rows.length === batch.length &&
        rows.every((row, i) => row.every((value, j) => value === batch[i][j])),
      `La comparaison intégrale des lignes a échoué pour ${table}.`,
    );
    lastKey = batch[batch.length - 1][0];
    count += batch.length;
  }
  const {
    rows: [total],
  } = await client.query(
    `SELECT count(*)::text AS count FROM ${pgTable(table)}`,
  );
  check(
    total.count === String(count),
    `Le nombre de lignes diffère pour ${table}.`,
  );
  return count;
}

async function restartSequence(sqlite, client, table) {
  const stored =
    sqlite
      .prepare('SELECT seq FROM sqlite_sequence WHERE name = ?')
      .pluck()
      .get(table) ?? 0n;
  const maxId = sqlite
    .prepare(`SELECT coalesce(max(id), 0) FROM ${quote(table)}`)
    .pluck()
    .get();
  check(
    typeof stored === 'bigint' && stored >= 0n,
    `Séquence SQLite invalide pour ${table}.`,
  );
  const nextId = (maxId > stored ? maxId : stored) + 1n;
  check(
    nextId > 0n && nextId <= MAX_INT,
    `Séquence d’identifiants PostgreSQL épuisée pour ${table}.`,
  );
  const {
    rows: [sequence],
  } = await client.query(
    `SELECT n.nspname AS schema, c.relname AS name
    FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE s.seqrelid = pg_get_serial_sequence($1, 'id')::regclass
      AND s.seqincrement = 1 AND s.seqmax = 2147483647 AND NOT s.seqcycle`,
    [pgTable(table)],
  );
  check(
    sequence?.schema === 'public',
    `Séquence PostgreSQL inattendue pour ${table}.`,
  );
  // RESTART est annulé avec la transaction, à la différence de setval().
  await client.query(
    `ALTER SEQUENCE ${quote(sequence.schema)}.${quote(
      sequence.name,
    )} RESTART WITH ${nextId}`,
  );
}

async function importSnapshot(sqlite, database, apply) {
  const { Client } = require('pg');
  const client = new Client({
    database,
    application_name: 'actograph-web-sqlite-import',
    connectionTimeoutMillis: 10000,
  });
  let stage = 'connexion PostgreSQL';
  let connected = false;
  try {
    await client.connect();
    connected = true;
    stage = 'vérification PostgreSQL';
    await client.query('BEGIN');
    await client.query(
      "SET LOCAL lock_timeout = '10s'; SET LOCAL search_path = pg_catalog",
    );
    await validateTarget(client, database);

    for (const table of Object.keys(ENTITIES)) {
      stage = `insertion de ${table}`;
      await insertRows(sqlite, client, table);
    }
    stage = 'vérification des références PostgreSQL';
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    const totals = {};
    for (const table of Object.keys(ENTITIES)) {
      stage = `comparaison de ${table}`;
      totals[table] = await compareRows(sqlite, client, table);
      if (TABLES[table][0].name === 'id') {
        stage = `séquence de ${table}`;
        await restartSequence(sqlite, client, table);
      }
    }
    stage = 'vérification des sessions';
    const { rowCount } = await client.query(
      `SELECT 1 FROM ${pgTable(SESSIONS)} LIMIT 1`,
    );
    check(
      rowCount === 0,
      'Des sessions existent dans la cible après le transfert.',
    );
    const sessionCount = sqlite
      .prepare(`SELECT count(*) FROM ${SESSIONS}`)
      .pluck()
      .get();

    stage = apply ? 'validation finale' : 'annulation de la simulation';
    const command = apply ? 'COMMIT' : 'ROLLBACK';
    const result = await client.query(command);
    check(
      result.command === command,
      'La validation PostgreSQL n’a pas abouti.',
    );
    return { totals, sessionCount };
  } catch (error) {
    if (connected) await client.query('ROLLBACK').catch(() => {});
    if (error instanceof MigrationError) throw error;
    const code = /^[A-Z0-9_]+$/.test(error.code ?? '')
      ? ` (${error.code})`
      : '';
    throw new MigrationError(`Échec pendant ${stage}${code}.`);
  } finally {
    await client.end();
  }
}

/**
 * Crée le schéma attendu par le transfert : la première migration, seule. L'API
 * applique les suivantes à son démarrage, sur les données reprises. `root` :
 * code de l'API, compilé (`dist`) ou non (`.`).
 */
async function initTarget(root) {
  const load = (path) => require(join(__dirname, '..', root, path));
  const { DataSource } = require('typeorm');
  const { default: api } = load('config/migrations.config');
  const { WebMigrations } = load('migrations/postgres');
  const [first] = WebMigrations;
  check(
    first?.name === PG_MIGRATION && api.options.type === 'postgres',
    'Configurer l’API pour PostgreSQL avant de préparer la cible.',
  );
  const target = new DataSource({ ...api.options, migrations: [first] });
  await target.initialize();
  try {
    await target.runMigrations();
  } finally {
    await target.destroy();
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      'init-target': { type: 'string' },
      source: { type: 'string' },
      'target-database': { type: 'string' },
      'dry-run': { type: 'boolean' },
      apply: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  if (values['init-target']) {
    await initTarget(values['init-target']);
    console.log('Schéma initial PostgreSQL prêt pour le transfert.');
    return;
  }
  check(
    values.source &&
      values['target-database'] &&
      Boolean(values['dry-run']) !== Boolean(values.apply),
    USAGE,
  );
  check(
    process.env.PGHOST && process.env.PGUSER,
    'Renseigner explicitement PGHOST et PGUSER pour la cible PostgreSQL.',
  );
  const { totals, sessionCount } = await withSnapshot(values.source, (sqlite) =>
    importSnapshot(sqlite, values['target-database'], values.apply),
  );
  for (const [table, count] of Object.entries(totals))
    console.log(`${table} : ${count} lignes comparées`);
  console.log(
    `web_sessions : 0 lignes transférées sur ${sessionCount} dans la source`,
  );
  console.log(
    values.apply
      ? 'Transfert validé.'
      : 'Simulation terminée. Les insertions et les changements de séquences ont été annulés.',
  );
}

main().catch((error) => {
  // Les diagnostics SQL natifs peuvent contenir des valeurs personnelles.
  const code = /^[A-Z0-9_]+$/.test(error.code ?? '') ? ` (${error.code})` : '';
  console.error(
    error instanceof MigrationError
      ? error.message
      : `Échec de préparation du transfert${code}.`,
  );
  process.exitCode = 1;
});
