import * as path from 'path';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { config } from 'dotenv';
import { getMode, isWebMode } from './mode';
import { configureDesktopTest, isDesktopTest } from './desktop-test';
import { WebSessions1797500000000 } from '../migrations/web/1797500000000-web-sessions';

// Import explicit entities and migrations for bundling compatibility
// When bundled with esbuild, glob patterns don't work, so we use explicit imports
import { AllEntities } from '../src/database/all-entities';
import { AllMigrations } from '../src/database/all-migrations';

// When nestjs is running as electron and PROD, the env path is passed as the 4th argument
// This is the case when the software is run as a desktop app
const _envPath = getMode() === 'electron' && process.env.PROD ? process.argv[4] : undefined
export const envPath = _envPath;

// When nestjs is called with --subprocess, the db path is passed as the 5th argument
// This is the case when the software is run as a desktop app
let _dbPath = getMode() === 'electron' && process.env.PROD ? process.argv[5] : ''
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

export const typeOrmConfig: TypeOrmModuleOptions = {
  type: process.env.DB_TYPE as any,
  host: process.env.DB_HOST,
  port: parseInt(<string>process.env.DB_PORT),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: desktopTestDatabase ?? `${_dbPath ?? ''}${process.env.DB_NAME}`,
  // Use explicit entity imports for bundling compatibility (esbuild)
  // This works both in development and production (bundled) mode
  entities: AllEntities,
  synchronize: false,
  // Use explicit migration imports for bundling compatibility (esbuild)
  migrations: isWebMode() ? [...AllMigrations, WebSessions1797500000000] : AllMigrations,
  // This TypeORM driver has no enableWAL option. Make the web setting explicit.
  ...(isWebMode() && process.env.DB_TYPE === 'better-sqlite3' ? {
    prepareDatabase: (db: import('better-sqlite3').Database) => {
      db.pragma('journal_mode = WAL');
    },
  } : {}),
  migrationsTableName: 'migrations_typeorm',
  migrationsRun: true,
  logging: false,
  // logging: true,
  ssl: process.env.DB_SSLCERT ? {
    ca: process.env.DB_SSLCERT,
  } : undefined,
  extra: {
    ssl: process.env.DB_SSLCERT ? {
        // Disregard mismatch between localhost and rds.amazonaws.com
        rejectUnauthorized: false 
    } : undefined
  },
};
