import * as path from 'path';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { config } from 'dotenv';
import { getMode, isWebMode } from './mode';
import { configureDesktopTest, isDesktopTest } from './desktop-test';
import { WebMigrations } from '../migrations/postgres';
import { WebSessions1797500000000 } from '../migrations/web/1797500000000-web-sessions';

// Import explicit entities and migrations for bundling compatibility
// When bundled with esbuild, glob patterns don't work, so we use explicit imports
import { AllEntities } from '../src/database/all-entities';
import { AllMigrations } from '../src/database/all-migrations';

// When nestjs is running as electron and PROD, the env path is passed as the 4th argument
// This is the case when the software is run as a desktop app
const _envPath =
  getMode() === 'electron' && process.env.PROD ? process.argv[4] : undefined;
export const envPath = _envPath;

// When nestjs is called with --subprocess, the db path is passed as the 5th argument
// This is the case when the software is run as a desktop app
let _dbPath =
  getMode() === 'electron' && process.env.PROD ? process.argv[5] : '';
// Use path.sep for cross-platform compatibility (/ on Unix, \ on Windows)
if (_dbPath && !_dbPath.endsWith(path.sep) && !_dbPath.endsWith('/')) {
  _dbPath += path.sep;
}
export const dbPath = _dbPath;

const desktopTestDatabase = isDesktopTest()
  ? configureDesktopTest(envPath)
  : undefined;
if (isWebMode()) {
  // Never read the desktop administrator, licence or database configuration.
  // Container and test processes only receive explicit environment variables.
  if (!['production', 'test'].includes(process.env.NODE_ENV ?? '')) {
    config({ path: '.env.web' });
    if (!isWebMode()) throw new Error('DEV_ELECTRON is forbidden in .env.web');
  }
} else if (!desktopTestDatabase) {
  config({
    path: envPath,
    // Desktop installs must use their bundled configuration even when launched
    // from a shell with unrelated DB/JWT variables already exported.
    override: Boolean(envPath),
  });
}

const common = {
  entities: AllEntities,
  synchronize: false,
  migrationsTableName: 'migrations_typeorm',
  migrationsRun: true,
  logging: false,
};

function databaseConfig(): TypeOrmModuleOptions {
  if (!isWebMode()) {
    return {
      ...common,
      type: 'better-sqlite3',
      database: desktopTestDatabase ?? `${dbPath ?? ''}${process.env.DB_NAME}`,
      migrations: AllMigrations,
    };
  }

  // Tests de compatibilité avec la première base web SQLite uniquement.
  if (
    process.env.NODE_ENV === 'test' &&
    process.env.DB_TYPE === 'better-sqlite3'
  ) {
    return {
      ...common,
      type: 'better-sqlite3',
      database: process.env.DB_NAME,
      migrations: [...AllMigrations, WebSessions1797500000000],
      prepareDatabase: (db: import('better-sqlite3').Database) => {
        db.pragma('journal_mode = WAL');
      },
    };
  }

  const ca = process.env.DB_SSLCERT;
  return {
    ...common,
    type: 'postgres',
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    migrations: WebMigrations,
    poolSize: Number(process.env.DB_POOL_SIZE ?? 10),
    connectTimeoutMS: 10_000,
    extra: { idleTimeoutMillis: 30_000 },
    ssl:
      process.env.DB_SSL === 'true' || ca
        ? { rejectUnauthorized: true, ca: ca || undefined }
        : false,
  };
}

export const typeOrmConfig = databaseConfig();
