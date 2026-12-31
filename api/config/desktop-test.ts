import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'dotenv';

export const isDesktopTest = (): boolean =>
  process.argv[2] === '--subprocess' && process.argv[6] === 'test';

export function getDesktopTestProfile(): string {
  const profile = process.argv[5];
  if (
    process.argv[2] !== '--subprocess' ||
    !process.env.PROD ||
    !profile ||
    !path.isAbsolute(profile) ||
    path.normalize(profile) !== profile ||
    path.basename(profile) !== 'ActoGraph Test' ||
    fs.realpathSync(profile) !== profile ||
    !fs.statSync(profile).isDirectory()
  ) {
    throw new Error('Invalid ActoGraph Test profile');
  }
  return profile;
}

function assertProfileEntry(
  profile: string,
  name: string,
  kind: 'file' | 'directory',
): string {
  const entry = path.join(profile, name);
  const stat = fs.lstatSync(entry, { throwIfNoEntry: false });
  if (
    stat &&
    (kind === 'directory'
      ? !stat.isDirectory()
      : !stat.isFile() || stat.nlink !== 1)
  ) {
    throw new Error(`Invalid ActoGraph Test profile entry: ${name}`);
  }
  return entry;
}

export function getDesktopTestAccessProfile(): string {
  const profile = getDesktopTestProfile();
  assertProfileEntry(profile, 'access.json', 'file');
  return profile;
}

export function configureDesktopTest(envPath: string | undefined): string {
  const profile = getDesktopTestProfile();
  if (!envPath || !path.isAbsolute(envPath)) {
    throw new Error('Missing ActoGraph Test configuration');
  }
  const settings = parse(fs.readFileSync(envPath));
  if (
    Object.keys(settings).length !== 3 ||
    settings.ACTOGRAPH_DESKTOP_CHANNEL !== 'test' ||
    settings.DB_TYPE !== 'better-sqlite3' ||
    settings.DB_NAME !== 'actograph.sqlite'
  ) {
    throw new Error('Invalid ActoGraph Test configuration');
  }
  const token = process.env.ACTOGRAPH_DESKTOP_TOKEN;
  const port = Number(process.argv[3]);
  if (!token || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Missing ActoGraph Test backend connection');
  }

  const database = assertProfileEntry(profile, settings.DB_NAME, 'file');
  for (const suffix of ['-journal', '-wal', '-shm']) {
    assertProfileEntry(profile, settings.DB_NAME + suffix, 'file');
  }
  const uploads = assertProfileEntry(profile, 'uploads', 'directory');
  const temporary = assertProfileEntry(profile, 'tmp', 'directory');
  fs.mkdirSync(temporary, { recursive: true });

  const localUrl = `http://127.0.0.1:${port}`;
  Object.assign(process.env, {
    APP_NAME: 'ActoGraph Test',
    API_URL: localUrl,
    FRONTEND_URL: 'null',
    DB_TYPE: settings.DB_TYPE,
    DB_NAME: settings.DB_NAME,
    DB_HOST: '',
    DB_PORT: '',
    DB_USERNAME: '',
    DB_PASSWORD: '',
    DB_SSLCERT: '',
    ACTOGRAPH_API: '',
    ACTOGRAPH_API_PASSWORD: '',
    ADMINUSER_LOGIN: '',
    ADMINUSER_PASSWORD: '',
    SENDGRID_API_KEY: '',
    JWT_SECRET: token,
    // 30 jours, comme la version officielle : une longue veille garde la session.
    JWT_REFRESH_GRACE_PERIOD_SECONDS: '2592000',
    UPLOAD_FOLDER: uploads,
    PUBLIC_UPLOADS_FOLDER: uploads,
    TMPDIR: temporary,
    TEMP: temporary,
    TMP: temporary,
  });
  return database;
}
