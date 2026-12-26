import {
  addLicense,
  callDoor,
  chooseAccess,
  DesktopHarness,
  endpointFile,
  folder,
  startDesktopHarness,
  stopDesktopHarness,
} from '../desktop/desktop-harness';
import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { DateModeEnum, License } from '@core/security/entities/license.entity';
import { Electron } from '@core/security/services/security/electron';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import * as passport from 'passport';
import request = require('supertest');
import { McpConfirmation } from '../db/entities/mcp-confirmation.entity';
import { Observation } from '@core/observations/entities/observation.entity';
import { McpDesktopKey } from '../db/entities/mcp-desktop-key.entity';
import { McpFile } from '../db/entities/mcp-file.entity';
import { McpIntervention } from '../db/entities/mcp-intervention.entity';
import { McpProjectIntervention } from '../db/entities/mcp-project-intervention.entity';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { OAuthToken } from '../db/entities/oauth-token.entity';
import { McpDb } from '../db/mcp-db';
import { ChronicleWriter } from '../domain/write/chronicle-writer';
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

  const becomeProfessional = async () => {
    await addLicense(h);
    await chooseAccess('license');
  };
  /** Processus d'ActoGraph Test, avec le profil que l'application exige. */
  const onTestChannel = async (work: () => Promise<void>) => {
    const { argv } = process;
    const profile = join(realpathSync(folder), 'ActoGraph Test');
    mkdirSync(profile, { recursive: true });
    process.argv = ['', '', '--subprocess', '1', '', profile, 'test'];
    process.env.PROD = '1';
    try {
      await work();
    } finally {
      process.argv = argv;
      delete process.env.PROD;
    }
  };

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
    const student = { entitled: true, reason: 'student', access: 'student' };
    const professional = {
      entitled: true,
      reason: 'professional',
      access: 'professional',
    };

    it('gives student access without a professional licence', async () => {
      expect(await check()).toEqual(student);
      await chooseAccess('student');
      expect(await check()).toEqual(student);
      await chooseAccess('license');
      expect(await check()).toEqual(student);
      await h.settings.enable(h.users.alice, accept);
      expect(await h.settings.view(h.users.alice)).toMatchObject({
        enabled: true,
        entitled: true,
        entitlementReason: 'student',
        access: 'student',
      });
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
    ])('keeps a licence that is %s at student level', async (_, values) => {
      await addLicense(h, values);
      await chooseAccess('license');
      expect(await check()).toEqual(student);
    });

    it('ignores the licence of someone else, or one left aside', async () => {
      const license = await addLicense(h, {
        user: { id: h.users.bob } as any,
      });
      await chooseAccess('license');
      expect(await check()).toEqual(student);
      // Retour à l'accès étudiant : la licence reste activée en base.
      await h.db.manager.update(
        License,
        { id: license.id },
        { user: { id: h.users.alice } },
      );
      expect(await check()).toEqual(professional);
      await chooseAccess('student');
      expect(await check()).toEqual(student);
    });

    it('gives student access on the test channel', async () => {
      await addLicense(h);
      await onTestChannel(async () => {
        // Un profil recopié d'ActoGraph, licence comprise, n'y change rien.
        await chooseAccess('license');
        expect(await check()).toEqual(student);
      });
    });

    it.each(['all', 'professional'])(
      'reads nothing from the environment (%s)',
      async (value) => {
        process.env.MCP_ENTITLEMENT = value;
        expect(await check()).toEqual(student);
        await becomeProfessional();
        expect(await check()).toEqual(professional);
      },
    );
  });

  describe('activation', () => {
    beforeEach(becomeProfessional);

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
          id: 1000 + userId,
          userId,
          epoch: 1,
          clientId: 'c',
          clientOrigin: 'recognized',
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
          grantId: 1000 + userId,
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
      ).toEqual([1000 + bob]);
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
    beforeEach(becomeProfessional);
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
        entitlementReason: 'professional',
        access: 'professional',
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

    describe('what the AI did', () => {
      const get = (path: string, user: number = h.users.alice) =>
        http.get(`/mcp-admin/${path}`).set('x-user', String(user));
      const undo = (id: number, body: object = {}, user?: number) =>
        post(`interventions/${id}/undo`, user).send(body);
      let chronicle: number;
      let other: number;

      /** Une écriture faite par l'IA, par le même chemin que ses outils. */
      const write = async (name: string, id = chronicle) => {
        const { epoch } = await h.db.manager.findOneByOrFail(McpSettings, {
          userId: h.users.alice,
        });
        const written = await h.module.get(ChronicleWriter).modify(
          h.context('alice', { epoch }),
          {
            tool: 'edit_chronicle',
            chronicleId: id,
            summary: `Named ${name}`,
          },
          async (manager) => {
            await manager.update(Observation, { id }, { name });
            return { result: null };
          },
        );
        return written.interventionId as number;
      };
      const nameOf = async (id: number) =>
        (await h.db.manager.findOneBy(Observation, { id }))?.name;

      beforeEach(async () => {
        await h.db.manager.clear(McpIntervention);
        await h.db.manager.clear(McpProjectIntervention);
        chronicle = await h.addChronicle('alice', { name: 'Marche' });
        other = await h.addChronicle('alice', { name: 'Course' });
      });

      it('answers nothing before any activation', async () => {
        await get('activity')
          .expect(200)
          .expect({ items: [], lastId: 0, lastProjectId: 0 });
        await get('activity?since=7')
          .expect(200)
          .expect({ items: [], lastId: 7, lastProjectId: 0 });
        await get('interventions').expect(200).expect([]);
        expect(await row()).toBeNull();
      });

      it('lists only what came after the starting point', async () => {
        await post('enable').send(accept).expect(200);
        const before = await write('A');
        const start = await get('activity').expect(200);
        expect(start.body).toEqual({
          items: [],
          lastId: before,
          lastProjectId: 0,
        });
        const first = await write('B');
        const second = await write('C', other);
        const { body } = await get(`activity?since=${before}`).expect(200);
        expect(body.lastId).toBe(second);
        expect(body.items).toEqual([
          {
            observationId: chronicle,
            interventionId: first,
            kind: 'modify',
            tool: 'edit_chronicle',
            clientName: 'Test client',
            summary: 'Named B',
            at: expect.any(Number),
            confirmed: false,
          },
          expect.objectContaining({ observationId: other }),
        ]);
        await get(`activity?since=${second}`).expect({
          items: [],
          lastId: second,
          lastProjectId: 0,
        });
      });

      it('shows a project change in its own cursor, without marking a chronicle', async () => {
        await post('enable').send(accept).expect(200);
        const since = (await get('activity').expect(200)).body.lastId;
        const { epoch } = await h.db.manager.findOneByOrFail(McpSettings, {
          userId: h.users.alice,
        });
        const created = (
          await h.callTool(h.context('alice', { epoch }), 'edit_project', {
            action: 'create',
            name: 'Projet',
            operations: [{ add: ['desk-' + chronicle] }],
          })
        ).structuredContent as { projectId: string; revision: string };
        const { body } = await get(`activity?since=${since}`).expect(200);
        expect(body.items).toEqual([]);
        expect(body.lastId).toBe(since);
        expect(body.lastProjectId).toBeGreaterThan(0);
        const next = (
          await h.callTool(h.context('alice', { epoch }), 'edit_project', {
            action: 'edit',
            projectId: created.projectId,
            revision: created.revision,
            operations: [{ description: 'Suite' }],
          })
        ).structuredContent;
        expect(next).toMatchObject({ status: 'done' });
        const after = (await get(`activity?since=${since}`).expect(200)).body;
        expect(after.lastProjectId).toBeGreaterThan(body.lastProjectId);
        expect(after.items).toEqual([]);
      });

      it('says which changes were confirmed', async () => {
        await post('enable').send(accept).expect(200);
        const id = await write('A');
        const { createdAt } = await h.db.manager.findOneByOrFail(
          McpIntervention,
          { id },
        );
        const confirmed = async () =>
          (await get('activity?since=0')).body.items[0].confirmed;
        expect(await confirmed()).toBe(false);
        const ticket = {
          hash: 'x',
          userId: h.users.alice,
          epoch: 1,
          clientId: 'c',
          tool: 'edit_chronicle',
          targetsHash: 't',
          expiresAt: createdAt + DAY,
        };
        await h.db.manager.insert(McpConfirmation, ticket);
        expect(await confirmed()).toBe(false);
        for (const [elapsed, expected] of [
          [-60_000, false],
          [-3, true],
          [3, true],
        ] as const) {
          await h.db.manager.update(
            McpConfirmation,
            { hash: 'x' },
            { usedAt: createdAt + elapsed },
          );
          expect(await confirmed()).toBe(expected);
        }
      });

      it('lets the user undo, even once the feature is off', async () => {
        await post('enable').send(accept).expect(200);
        const first = await write('A');
        const second = await write('B');
        await write('C', other);
        const list = await get(
          `interventions?chronicleId=${chronicle}&limit=1`,
        ).expect(200);
        expect(list.body).toEqual([
          expect.objectContaining({
            id: second,
            observationName: 'B',
            canUndo: true,
          }),
        ]);
        await post('disable').expect(200);
        await get('activity?since=0').expect({
          items: [],
          lastId: 0,
          lastProjectId: 0,
        });
        expect((await get('interventions').expect(200)).body).toHaveLength(3);

        const later = await undo(first).expect(409);
        expect(later.body.code).toBe('LATER_INTERVENTIONS');
        expect(await nameOf(chronicle)).toBe('B');
        await h.db.manager.update(
          Observation,
          { id: chronicle },
          { description: 'by hand' },
        );
        const done = await undo(first, { includeLater: true }).expect(200);
        expect(done.body).toEqual({
          interventionId: expect.any(Number),
          displayChangesReverted: false,
          observationId: chronicle,
          observationName: 'Marche',
          state: 'active',
          overwroteManualWork: expect.any(Boolean),
          reverted: [second, first].map((id) =>
            expect.objectContaining({ id, summary: expect.any(String) }),
          ),
        });
        expect(await nameOf(chronicle)).toBe('Marche');
        expect(await nameOf(other)).toBe('C');
        expect((await undo(first).expect(409)).body.code).toBe(
          'ALREADY_UNDONE',
        );
        await undo(999999).expect(404);
      });

      it('answers the local account only, and refuses bad input', async () => {
        const { bob } = h.users;
        await post('enable').send(accept).expect(200);
        const id = await write('A');
        await http.get('/mcp-admin/activity').expect(401);
        await http.get('/mcp-admin/interventions').expect(401);
        await http.post(`/mcp-admin/interventions/${id}/undo`).expect(401);
        await get('activity', bob).expect(403);
        await get('interventions', bob).expect(403);
        await undo(id, {}, bob).expect(403);
        for (const path of [
          'activity?since=-1',
          'activity?since=abc',
          'activity?since=1.5',
          'interventions?chronicleId=0',
          'interventions?limit=201',
          'interventions?userId=2',
        ]) {
          await get(path).expect(400);
        }
        await undo(id, { includeLater: 'yes' }).expect(400);
        await post('interventions/abc/undo').send({}).expect(400);
        expect(await nameOf(chronicle)).toBe('A');
      });
    });
  });
});
