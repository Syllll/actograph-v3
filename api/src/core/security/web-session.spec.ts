import { ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import axios from 'axios';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request = require('supertest');
import { DataSource } from 'typeorm';
import { AllEntities } from '../../database/all-entities';
import { AllMigrations } from '../../database/all-migrations';
import { configureWebHttp } from '../../web-http';
import { WebAccountService } from './services/web-account.service';

describe('Web API with site identities and SQLite migrations', () => {
  const originalEnv = process.env;
  const dir = mkdtempSync(join(tmpdir(), 'actograph-session-'));
  let app: NestExpressApplication;
  let db: DataSource;
  let accounts: WebAccountService;
  let jwt: JwtService;
  let http: ReturnType<typeof request>;
  const exchange = (siteToken: string) =>
    http.post('/security/web/session').send({ siteToken });
  const login = async (id: number): Promise<string> =>
    (await exchange('site-' + id).expect(200)).body.token;
  const current = (token: string) =>
    http.get('/users/current').set('Authorization', 'Bearer ' + token);
  const refresh = (token: string) =>
    http.post('/auth-jwt/refreshToken').send({ token });
  const count = async (table: string) =>
    (await db.query(`SELECT count(*) AS n FROM "${table}"`))[0].n;
  const site = jest.spyOn(axios, 'get');

  beforeAll(async () => {
    process.env = {
      NODE_ENV: 'test',
      JWT_SECRET: 'isolated-test-key',
      DB_TYPE: 'better-sqlite3',
      DB_NAME: join(dir, 'test.sqlite'),
      ACTOGRAPH_SITE_API_URL: 'https://site.invalid/api/',
      ADMINUSER_LOGIN: 'must-not-exist',
      ADMINUSER_PASSWORD: 'must-not-exist',
      ALLOW_REGISTER_NEW_USER_FROM_AUTH_JWT: 'true',
    };
    site.mockImplementation(async (_url, config) => {
      const header = config?.headers?.Authorization;
      const id = Number(String(header).replace(/^Bearer site-/, ''));
      return {
        status: 200,
        data: {
          id,
          firstname: 'Alice',
          lastname: 'Exemple',
          roles: ['admin'],
          email: 'private@example.test',
        },
      };
    });

    // Base déjà migrée côté bureau, avec un nom identique à celui que
    // suggérait le premier plan pour l'étudiant 42.
    const desktop = await new DataSource({
      type: 'better-sqlite3',
      database: join(dir, 'test.sqlite'),
      entities: AllEntities,
      migrations: AllMigrations,
      migrationsTableName: 'migrations_typeorm',
      migrationsRun: true,
    }).initialize();
    await desktop.query(
      `INSERT INTO "user-jwt" (username,password) VALUES ('aio-42','disabled')`,
    );
    await desktop.query(
      `INSERT INTO users(userJwtId,roles) VALUES (1,'admin')`,
    );
    expect(
      await desktop.query(
        "SELECT name FROM sqlite_master WHERE name LIKE 'web_%'",
      ),
    ).toEqual([]);
    await desktop.destroy();

    const { AppModule } = await import('../../app.module');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureWebHttp(app);
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        forbidUnknownValues: true,
      }),
    );
    await app.listen(0, '127.0.0.1');
    db = app.get(DataSource);
    accounts = app.get(WebAccountService);
    jwt = app.get(JwtService);
    http = request(app.getHttpServer());
  }, 30000);

  afterAll(async () => {
    await app?.close();
    jest.restoreAllMocks();
    process.env = originalEnv;
    rmSync(dir, { recursive: true, force: true });
  });

  it('enables WAL and exposes only the intended controllers', async () => {
    expect(await db.query('PRAGMA journal_mode')).toEqual([
      { journal_mode: 'wal' },
    ]);
    expect(await count('users')).toBe(1);
    await http
      .get('/security/say-hi')
      .expect(200, 'hi')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect('Cache-Control', 'no-store');
    for (const path of [
      'login',
      'register',
      'recuperation',
      'password-forgot',
    ]) {
      await http
        .post('/auth-jwt/' + path)
        .send({})
        .expect(404);
    }
    for (const path of [
      '/',
      '/users-admin',
      '/users-admin/1',
      '/users-admin/paginate',
      '/users/abc/resetPassword-token',
      '/auth-jwt/logout',
      '/security/electron/local-user-name',
      '/security/enabled-license',
    ]) {
      await http.get(path).expect(404);
    }
    for (const path of ['/users/current', '/users/choosePasswordAfterReset']) {
      await http.patch(path).send({}).expect(404);
    }
    for (const action of [
      'determine-access',
      'activate-license',
      'activate-student',
      'reset-access',
    ]) {
      await http.post('/security/electron/' + action).expect(404);
    }
    await http.post('/users-admin').expect(404);
    await http.patch('/users-admin/resetPassword/1').expect(404);
    await http.patch('/users-admin/current').expect(404);
    await http.delete('/users-admin/1').expect(404);
    await current(jwt.sign({ id: 1 })).expect(401);
    await refresh(jwt.sign({ id: 1 })).expect(401);
  });

  it('rejects invalid bodies and site responses without exposing credentials', async () => {
    await exchange('non valide').expect(400);
    await exchange('x'.repeat(17000)).expect(413);
    await http
      .post('/security/web/session')
      .set('Content-Type', 'application/json')
      .send('{"siteToken":"private"')
      .expect(400);
    expect(site).not.toHaveBeenCalled();
    for (const response of [
      { status: 401, data: { id: 42 } },
      { status: 200, data: { id: '42' } },
      { status: 200, data: { id: 0 } },
      { status: 200, data: { id: 42, enabled: false } },
      { status: 200, data: null },
    ]) {
      site.mockResolvedValueOnce(response);
      await exchange('site-42').expect(401);
    }
    const error = jest.spyOn(console, 'error');
    site.mockRejectedValueOnce(new Error('timeout Bearer secret'));
    const res = await exchange('secret').expect(401);
    expect(res.text).not.toContain('secret');
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
    expect(await count('web_identities')).toBe(0);
  });

  it('serializes first logins, preserves the unrelated admin and allows only the latest session', async () => {
    const tokens = await Promise.all([login(42), login(42)]);
    expect(site).toHaveBeenCalledWith(
      'https://site.invalid/api/users/current',
      expect.objectContaining({
        headers: { Authorization: 'Bearer site-42' },
        timeout: 10000,
        maxRedirects: 0,
      }),
    );
    expect(await count('users')).toBe(2);
    expect(await count('web_identities')).toBe(1);
    expect(await count('web_sessions')).toBe(1);
    const responses = await Promise.all(tokens.map(current));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 401]);
    const profile = responses.find((r) => r.status === 200);
    if (!profile) throw new Error('Missing profile');
    expect(profile.body).toMatchObject({
      firstname: 'Alice',
      fullname: 'Alice Exemple',
      roles: ['user'],
    });
    expect(profile.body.id).not.toBe(1);
    expect(profile.text).not.toMatch(
      /private@example|password|site-42|aio-42|sid/,
    );
    const next = await login(42);
    for (const old of tokens) await refresh(old).expect(401);
    const user = await current(next).expect(200);
    expect(user.body.id).toBe(profile.body.id);
    const renewed = await refresh(next).expect(200);
    await http
      .delete('/security/web/session')
      .set('Authorization', 'Bearer ' + next)
      .expect(204);
    await current(renewed.body.token).expect(401);
    await refresh(renewed.body.token).expect(401);
    await http
      .get('/observations')
      .set('Authorization', 'Bearer ' + next)
      .expect(401);
  });

  it('cannot refresh beyond the absolute deadline, even after repeated renewals', async () => {
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    try {
      let token = await login(30);
      const initial = jwt.decode(token) as { iat: number; exp: number };
      expect(initial.exp - initial.iat).toBe(3600);
      for (let halfHour = 1; halfHour <= 47; halfHour++) {
        clock.mockReturnValue(start + halfHour * 1800000);
        token = (await refresh(token).expect(200)).body.token;
      }
      expect(jwt.decode(token)).toMatchObject({ exp: initial.iat + 86400 });
      clock.mockReturnValue(start + 86400000);
      await refresh(token).expect(401);
      await current(token).expect(401);
    } finally {
      clock.mockRestore();
    }
  });

  it('permits a classroom behind one IP while limiting each site account', async () => {
    const tokens = await Promise.all(
      Array.from({ length: 50 }, (_, i) => login(100 + i)),
    );
    await Promise.all(tokens.map((token) => current(token).expect(200)));
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 120000);
    try {
      for (let i = 0; i < 10; i++) await login(222);
      await exchange('site-222').expect(429);
      await login(223);
    } finally {
      clock.mockRestore();
    }
  });

  it('limits anonymous exchanges before the site request without blocking logout', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 180000);
    try {
      const token = await login(505);
      const calls = site.mock.calls.length;
      for (let i = 0; i < 179; i++) await exchange('invalid token').expect(400);
      await exchange('site-506').expect(429).expect('Retry-After', /^\d+$/);
      expect(site.mock.calls).toHaveLength(calls);
      await http
        .delete('/security/web/session')
        .set('Authorization', 'Bearer ' + token)
        .expect(204);
      await current(token).expect(401);
    } finally {
      clock.mockRestore();
    }
  });

  it('revokes a valid session even after the per-user request quota is exhausted', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now());
    try {
      const token = await login(507);
      const revoke = (bearer: string) =>
        http
          .delete('/security/web/session')
          .set('Authorization', 'Bearer ' + bearer);
      for (let i = 0; i < 300; i++) await current(token).expect(200);
      await current(token).expect(429);
      await http
        .delete('/users/current')
        .set('Authorization', 'Bearer ' + token)
        .expect(429);
      await revoke(token + 'invalid').expect(401);
      const renewed = await refresh(token).expect(200);
      await revoke(token).expect(204);
      await refresh(renewed.body.token).expect(401);
      await current(token).expect(401);
      await revoke(token).expect(401);
    } finally {
      clock.mockRestore();
    }
  }, 15000);

  it('limits non-session JSON bodies before parsing or routing', async () => {
    const payload = Buffer.alloc(25 * 1024 * 1024 + 1, ' ');
    await http
      .post('/observations')
      .set('Content-Type', 'application/json')
      .send(payload)
      .expect(413);
  });

  async function createExamples(id: number) {
    const token = await login(id);
    const auth = 'Bearer ' + token;
    const user = (await current(token).expect(200)).body;
    const clone = async () =>
      (
        await http
          .post('/observations/clone-example')
          .set('Authorization', auth)
          .expect(201)
      ).body.id;
    const active = await clone();
    const hidden = await clone();
    await db.query(
      "UPDATE observations SET deletedAt=datetime('now') WHERE id=?",
      [hidden],
    );
    await db.query('UPDATE protocols SET userId=NULL WHERE observationId=?', [
      hidden,
    ]);
    await db.query('INSERT INTO protocols (userId) VALUES (?)', [user.id]);
    return { token, user, active, hidden };
  }

  async function inventory() {
    const tables = [
      'users',
      'user-jwt',
      'web_identities',
      'web_sessions',
      'observations',
      'readings',
      'protocols',
      'activity-graphs',
      'licenses',
    ];
    return Object.fromEntries(
      await Promise.all(
        tables.map(async (table) => [table, await count(table)]),
      ),
    );
  }

  it('rolls back a failed erasure, then removes all local data and sessions but keeps other users', async () => {
    const other = await createExamples(800);
    const baseline = await inventory();
    const owner = await createExamples(801);
    const before = await inventory();
    expect(before.readings).toBeGreaterThan(baseline.readings);
    expect(before.protocols).toBe(baseline.protocols + 3);
    await db.query(
      "CREATE TRIGGER reject_delete BEFORE DELETE ON users BEGIN SELECT RAISE(ABORT, 'rollback'); END",
    );
    try {
      await expect(accounts.deleteCurrent(owner.user.id)).rejects.toThrow(
        'rollback',
      );
      expect(await inventory()).toEqual(before);
    } finally {
      await db.query('DROP TRIGGER reject_delete');
    }

    await http.delete('/users/current').expect(401);
    await http
      .delete('/users/current')
      .set('Authorization', 'Bearer ' + owner.token)
      .expect(204);
    expect(await inventory()).toEqual(baseline);
    await current(owner.token).expect(401);
    await refresh(owner.token).expect(401);
    await current(other.token).expect(200);
    await http
      .get('/observations/' + other.active)
      .set('Authorization', 'Bearer ' + other.token)
      .expect(200);
    expect(await db.query('PRAGMA foreign_key_check')).toEqual([]);

    const again = await login(801);
    expect((await current(again).expect(200)).body.id).not.toBe(owner.user.id);
    await http
      .get('/observations')
      .set('Authorization', 'Bearer ' + again)
      .expect(200, []);
  });

  it('purges only inactive web accounts, retaining the latest sign-in and desktop data', async () => {
    const now = Date.now();
    const day = 86400000;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now - 31 * day);
    try {
      const inactive = await createExamples(900);
      const recent = await createExamples(901);
      clock.mockReturnValue(now);
      const token = await login(901);
      expect(await accounts.purge(undefined)).toBe(0);
      expect(await accounts.purge(-1)).toBe(0);
      expect(await accounts.purge(30)).toBe(1);
      expect(
        await db.query('SELECT id FROM users WHERE id=?', [inactive.user.id]),
      ).toEqual([]);
      expect(
        await db.query('SELECT id FROM observations WHERE userId=?', [
          inactive.user.id,
        ]),
      ).toEqual([]);
      expect(
        await db.query('SELECT id FROM protocols WHERE userId=?', [
          inactive.user.id,
        ]),
      ).toEqual([]);
      expect(await db.query('SELECT id FROM users WHERE id=1')).toHaveLength(1);
      expect(await db.query('PRAGMA foreign_key_check')).toEqual([]);
      await current(token).expect(200);
      await http
        .get('/observations/' + recent.active)
        .set('Authorization', 'Bearer ' + token)
        .expect(200);
    } finally {
      clock.mockRestore();
    }
  });
});
