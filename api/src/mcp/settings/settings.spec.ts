import {
  addLicense,
  callDoor,
  chooseAccess,
  DesktopHarness,
  endpointFile,
  startDesktopHarness,
  stopDesktopHarness,
} from '../desktop/desktop-harness';
import { DateModeEnum, License } from '@core/security/entities/license.entity';
import { Electron } from '@core/security/services/security/electron';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import * as passport from 'passport';
import request = require('supertest');
import { McpConfirmation } from '../db/entities/mcp-confirmation.entity';
import { McpDesktopKey } from '../db/entities/mcp-desktop-key.entity';
import { McpFile } from '../db/entities/mcp-file.entity';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { OAuthToken } from '../db/entities/oauth-token.entity';
import { McpDb } from '../db/mcp-db';
import { localUsername } from '../desktop/local-user';
import { McpEntitlement } from './entitlement';

const accept = { acceptedWarning: true } as const;
const DAY = 86_400_000;

describe('MCP settings (desktop)', () => {
  let h: DesktopHarness;
  const row = (user: 'alice' | 'bob' = 'alice') =>
    h.db.manager.findOneBy(McpSettings, { userId: h.users[user] });
  const check = () =>
    h.module
      .get(McpDb)
      .read((manager) =>
        h.module.get(McpEntitlement).check(manager, h.users.alice),
      );

  beforeAll(async () => {
    h = await startDesktopHarness();
  });
  beforeEach(async () => {
    delete process.env.MCP_ENTITLEMENT;
    await h.settings.disable(h.users.alice);
    await h.db.manager.clear(McpSettings);
    await h.db.manager.clear(License);
    await chooseAccess(null);
  });
  afterAll(() => stopDesktopHarness(h));

  it('names the local account like the rest of the application', () => {
    const electron = new Electron({} as any);
    expect(localUsername()).toBe(electron.getLocalUsername());
  });

  describe('entitlement', () => {
    const refused = { entitled: false, reason: 'not-professional' };
    const professional = { entitled: true, reason: 'professional' };

    it('refuses without a professional licence', async () => {
      expect(await check()).toEqual(refused);
      await chooseAccess('student');
      expect(await check()).toEqual(refused);
      await chooseAccess('license');
      expect(await check()).toEqual(refused);
      await expect(
        h.settings.enable(h.users.alice, accept),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: 'MCP_NOT_ENTITLED', reason: 'not-professional' },
      });
      expect(await row()).toBeNull();
    });

    it.each<[string, Partial<License>]>([
      ['with an end date', {}],
      ['ending today', { endDate: new Date() }],
      ['with a duration', { dateMode: DateModeEnum.Duration, duration: 9999 }],
      ['without limit', { hasTimeLimit: false, endDate: null }],
    ])('accepts a valid licence %s', async (_, values) => {
      await addLicense(h, values);
      await chooseAccess('license');
      expect(await check()).toEqual(professional);
    });

    it.each<[string, Partial<License>]>([
      ['expired', { endDate: new Date(Date.now() - 2 * DAY) }],
      ['not started', { startDate: new Date(Date.now() + 2 * DAY) }],
      ['with no end', { endDate: null }],
      ['disabled', { enabled: false }],
      ['spent', { dateMode: DateModeEnum.Duration, duration: 1 }],
    ])('refuses a licence that is %s', async (_, values) => {
      await addLicense(h, values);
      await chooseAccess('license');
      expect(await check()).toEqual(refused);
    });

    it('refuses the licence of someone else, or one left aside', async () => {
      const license = await addLicense(h, {
        user: { id: h.users.bob } as any,
      });
      await chooseAccess('license');
      expect(await check()).toEqual(refused);
      // Retour à l'accès étudiant : la licence reste activée en base.
      await h.db.manager.update(
        License,
        { id: license.id },
        { user: { id: h.users.alice } },
      );
      expect(await check()).toEqual(professional);
      await chooseAccess('student');
      expect(await check()).toEqual(refused);
    });

    it('opens to all with one setting, and to the test channel', async () => {
      process.env.MCP_ENTITLEMENT = 'all';
      expect(await check()).toEqual({ entitled: true, reason: 'open' });
      process.env.MCP_ENTITLEMENT = 'ALL ';
      expect(await check()).toEqual(refused);
      delete process.env.MCP_ENTITLEMENT;
      const { argv } = process;
      process.argv = ['', '', '--subprocess', '1', '', '', 'test'];
      try {
        expect(await check()).toEqual({
          entitled: true,
          reason: 'test-channel',
        });
      } finally {
        process.argv = argv;
      }
    });
  });

  describe('activation', () => {
    beforeEach(() => {
      process.env.MCP_ENTITLEMENT = 'all';
    });

    it('changes epoch at each transition, and only then', async () => {
      const { alice } = h.users;
      await h.settings.disable(alice);
      expect(await row()).toBeNull();
      await h.settings.enable(alice, accept);
      const first = await row();
      expect(first).toMatchObject({ enabled: true, epoch: 1 });
      expect(first?.enabledAt).toBeGreaterThan(Date.now() - 10_000);
      expect(first?.warningAcceptedAt).toBe(first?.enabledAt);
      const { key } = await h.settings.createDesktopKey(alice);
      await h.settings.enable(alice, accept);
      expect(await row()).toEqual(first);
      const port = h.door.state.port as number;
      expect((await callDoor(port, key)).status).toBe(200);
      await h.settings.disable(alice);
      await h.settings.disable(alice);
      expect(await row()).toMatchObject({ enabled: false, epoch: 2 });
      await h.settings.enable(alice, accept);
      expect(await row()).toMatchObject({ enabled: true, epoch: 3 });
    });

    it('erases every access of this account, and no other', async () => {
      const { manager } = h.db;
      const now = Date.now();
      const { alice, bob } = h.users;
      await h.settings.enable(alice, accept);
      await h.settings.createDesktopKey(alice);
      for (const userId of [alice, bob]) {
        const name = `u${userId}`;
        await manager.insert(McpConfirmation, {
          hash: name,
          userId,
          epoch: 1,
          clientId: 'c',
          tool: 't',
          targetsHash: 'h',
          expiresAt: now,
        });
        await manager.insert(McpFile, {
          id: name,
          userId,
          name,
          mime: 'text/csv',
          bytes: '',
          expiresAt: now,
        });
        await manager.insert(OAuthGrant, {
          id: name,
          userId,
          epoch: 1,
          clientId: 'c',
          redirectUri: 'r',
          scope: 's',
          resource: 'r',
          codeHash: name,
          codeChallenge: 'c',
          codeExpiresAt: now,
          createdAt: now,
          expiresAt: now,
        });
        await manager.insert(OAuthToken, {
          hash: name,
          grantId: name,
          kind: 'refresh',
          expiresAt: now,
        });
      }
      await h.settings.disable(alice);
      for (const entity of [McpConfirmation, McpFile] as const) {
        const left = await manager.find<{ userId: number }>(entity);
        expect(left.map(({ userId }) => userId)).toEqual([bob]);
      }
      expect(await manager.count(McpDesktopKey)).toBe(0);
      expect(
        (await manager.find(OAuthToken)).map(({ grantId }) => grantId),
      ).toEqual([`u${bob}`]);
      expect(await manager.findOneBy(OAuthGrant, { userId: alice })).toEqual(
        expect.objectContaining({
          revokedAt: expect.any(Number),
          revokeReason: 'disabled',
        }),
      );
      expect(
        await manager.findOneBy(OAuthGrant, { userId: bob }),
      ).toMatchObject({ revokedAt: null });
    });

    it('needs an activation before a key, and a valid user id', async () => {
      await expect(
        h.settings.createDesktopKey(h.users.alice),
      ).rejects.toMatchObject({ status: 409 });
      for (const id of [undefined, null, 0, '1'] as any[]) {
        await expect(h.settings.disable(id)).rejects.toThrow('user id');
        await expect(h.settings.view(id)).rejects.toThrow('user id');
      }
    });
  });

  describe('routes', () => {
    let app: INestApplication;
    let http: ReturnType<typeof request>;
    beforeAll(async () => {
      // Le vrai `JwtAuthGuard`, avec une session de test à la place du jeton.
      passport.use('jwt-user', {
        authenticate(this: any, req: any) {
          const id = Number(req.headers['x-user']);
          if (!id) return this.fail(401);
          const role = req.headers['x-admin'] ? 'Admin' : 'User';
          return this.success({ id, roles: [UserRoleEnum[role]] });
        },
      } as any);
      app = h.module.createNestApplication({ logger: false });
      app.useGlobalPipes(
        new ValidationPipe({
          transform: true,
          whitelist: true,
          forbidNonWhitelisted: true,
          forbidUnknownValues: true,
        }),
      );
      await app.init();
      http = request(app.getHttpServer());
    });
    beforeEach(() => {
      process.env.MCP_ENTITLEMENT = 'all';
    });
    afterAll(() => passport.unuse('jwt-user'));

    const post = (path: string, user: number = h.users.alice) =>
      http.post(`/mcp-admin/${path}`).set('x-user', String(user));

    it('runs from activation to a working key, then off', async () => {
      const settings = () =>
        http.get('/mcp-admin/settings').set('x-user', String(h.users.alice));
      const off = await settings().expect(200);
      expect(off.body).toEqual({
        enabled: false,
        entitled: true,
        entitlementReason: 'open',
        door: 'desktop',
        enabledAt: null,
        desktop: { listening: false, endpointFile, key: null },
      });
      const on = await post('enable').send(accept).expect(200);
      expect(on.body).toMatchObject({
        enabled: true,
        desktop: { listening: true, port: expect.any(Number), key: null },
      });
      const created = await post('desktop-key').expect(200);
      expect(created.header['cache-control']).toBe('no-store');
      expect(created.body).toEqual({
        key: expect.stringMatching(/^agk_[\w-]{43}$/),
        endpointFile,
      });
      const { port } = on.body.desktop;
      expect((await callDoor(port, created.body.key)).status).toBe(200);
      const after = await settings().expect(200);
      expect(after.body.desktop.key).toEqual({
        createdAt: expect.any(Number),
        lastUsedAt: expect.any(Number),
      });
      // La clé n'est montrée qu'une fois.
      expect(JSON.stringify(after.body)).not.toContain('agk_');
      const disabled = await post('disable').expect(200);
      expect(disabled.body).toMatchObject({
        enabled: false,
        desktop: { listening: false, key: null },
      });
    });

    it('requires the accepted warning', async () => {
      for (const body of [
        undefined,
        {},
        { acceptedWarning: false },
        { acceptedWarning: 'true' },
        { acceptedWarning: 1 },
        { acceptedWarning: true, userId: 2 },
      ]) {
        await post('enable').send(body).expect(400);
      }
      expect(await row()).toBeNull();
    });

    it('answers the local account only, administrators included', async () => {
      await http.get('/mcp-admin/settings').expect(401);
      const { bob } = h.users;
      const forbidden = (path: string) =>
        post(path, bob).set('x-admin', '1').send(accept).expect(403);
      await http
        .get('/mcp-admin/settings')
        .set({ 'x-user': String(bob), 'x-admin': '1' })
        .expect(403);
      await forbidden('enable');
      await post('disable', bob).expect(403);
      await post('desktop-key', bob).expect(403);
      expect(await row('bob')).toBeNull();
      await post('visit').expect(404);
    });
  });
});
