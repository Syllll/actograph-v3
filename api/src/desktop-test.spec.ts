import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { configureDesktopTest } from '../config/desktop-test';
import { getConfigPath } from '../config/path';

describe('ActoGraph Test backend configuration', () => {
  const originalEnv = process.env;
  const originalArgv = process.argv;
  let root: string;
  let profile: string;
  let envFile: string;

  beforeEach(() => {
    root = fs.mkdtempSync(
      path.join(fs.realpathSync(os.tmpdir()), 'desktop-test-'),
    );
    profile = path.join(root, 'ActoGraph Test');
    fs.mkdirSync(profile);
    envFile = path.join(root, '.env');
    fs.writeFileSync(
      envFile,
      'ACTOGRAPH_DESKTOP_CHANNEL=test\nDB_TYPE=better-sqlite3\nDB_NAME=actograph.sqlite\n',
    );
    process.env = {
      ...originalEnv,
      PROD: 'true',
      DB_TYPE: 'postgres',
      JWT_SECRET: 'ambient-value',
      ACTOGRAPH_API: 'https://example.invalid',
      ACTOGRAPH_DESKTOP_TOKEN: 'test-session-token',
      XDG_CONFIG_HOME: root,
    };
    process.argv = [
      'node',
      'main',
      '--subprocess',
      '31234',
      envFile,
      profile,
      'test',
    ];
  });

  afterEach(() => {
    process.env = originalEnv;
    process.argv = originalArgv;
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('uses the packaged SQLite config and confines writable paths to the Test profile', () => {
    expect(configureDesktopTest(envFile)).toBe(
      path.join(profile, 'actograph.sqlite'),
    );
    expect(process.env).toMatchObject({
      DB_TYPE: 'better-sqlite3',
      API_URL: 'http://127.0.0.1:31234',
      JWT_SECRET: 'test-session-token',
      ACTOGRAPH_API: '',
      UPLOAD_FOLDER: path.join(profile, 'uploads'),
      TMPDIR: path.join(profile, 'tmp'),
    });
  });

  test('ignores a legacy stable license', async () => {
    const home = jest.spyOn(os, 'homedir').mockReturnValue(root);
    try {
      const legacy = path.join(root, 'actograph');
      fs.mkdirSync(legacy);
      fs.writeFileSync(
        path.join(legacy, 'access.json'),
        '{"type":"license","key":"LEGACY"}',
      );
      await expect(getConfigPath()).resolves.toBe(profile);
      expect(fs.readdirSync(profile)).toEqual([]);
    } finally {
      home.mockRestore();
    }
  });

  test('refuses a config override and a profile without the Test identity', () => {
    fs.appendFileSync(envFile, 'ACTOGRAPH_API=https://example.invalid\n');
    expect(() => configureDesktopTest(envFile)).toThrow(
      'Invalid ActoGraph Test configuration',
    );
    process.argv[5] = root;
    expect(() => configureDesktopTest(envFile)).toThrow(
      'Invalid ActoGraph Test profile',
    );
  });

  test('rejects a database linked to a different profile', () => {
    const database = path.join(root, 'stable.sqlite');
    fs.writeFileSync(database, 'sentinel');
    fs.linkSync(database, path.join(profile, 'actograph.sqlite'));
    expect(() => configureDesktopTest(envFile)).toThrow(
      'Invalid ActoGraph Test profile entry',
    );
    expect(fs.readFileSync(database, 'utf8')).toBe('sentinel');
  });
});
