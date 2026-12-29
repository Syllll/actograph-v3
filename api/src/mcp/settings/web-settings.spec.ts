// Avant tout import : la liste des contrôleurs se décide au chargement.
delete process.env.DEV_ELECTRON;
delete process.env.MCP_ENTITLEMENT;
process.env.MCP_PUBLIC_URL = 'https://actograph.example';

import { Observation } from '../../core/observations/entities/observation.entity';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { OAuthToken } from '../db/entities/oauth-token.entity';
import { McpDb } from '../db/mcp-db';
import { DesktopDoor } from '../desktop/desktop-door';
import { DESKTOP_PROVIDERS } from '../desktop/providers';
import { ChronicleWriter } from '../domain/write/chronicle-writer';
import { McpHarness, startMcpHarness } from '../test/mcp-harness';
import {
  McpAbsentController,
  McpAdminController,
} from './mcp-admin.controller';
import { SETTINGS_CONTROLLERS } from './providers';
import { McpSettingsService } from './settings.service';

const accept = { acceptedWarning: true } as const;
const DAY = 86_400_000;

describe('MCP settings (web)', () => {
  let h: McpHarness;
  let settings: McpSettingsService;
  let controller: McpAdminController;
  const session = (professionalUntil?: number | null, age = 0) => ({
    user: {
      id: h.users.alice as number,
      professionalUntil,
      signedInAt: Date.now() - age,
    },
  });
  const row = () =>
    h.db.manager.findOneBy(McpSettings, { userId: h.users.alice });

  beforeAll(async () => {
    h = await startMcpHarness();
    settings = h.module.get(McpSettingsService);
    controller = h.module.get(McpAdminController);
  });
  beforeEach(() => h.db.manager.delete(McpSettings, { userId: h.users.alice }));
  afterAll(async () => {
    delete process.env.MCP_PUBLIC_URL;
    await h?.stop();
  });

  it('exists only with a public address, and never opens a local door', () => {
    expect(SETTINGS_CONTROLLERS).toEqual([McpAdminController]);
    expect(DESKTOP_PROVIDERS).toEqual([]);
    expect(() => h.module.get(DesktopDoor)).toThrow();
    delete process.env.MCP_PUBLIC_URL;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const [only, ...others] = require('./providers').SETTINGS_CONTROLLERS;
      expect(only.name).toBe(McpAbsentController.name);
      expect(others).toEqual([]);
    });
  });

  it('follows the status seen at the last visit', async () => {
    const reason = async () =>
      (await settings.view(h.users.alice)).entitlementReason;
    expect(await reason()).toBe('student');
    // Site injoignable : rien n'est écrit, rien n'est déduit.
    await controller.visit(session(undefined));
    expect(await row()).toBeNull();

    const view = await controller.visit(session(Date.now() + DAY));
    expect(view).toMatchObject({
      door: 'web',
      enabled: true,
      entitled: true,
      entitlementReason: 'professional',
    });
    expect(view).not.toHaveProperty('desktop');

    await controller.visit(session(undefined));
    expect(await reason()).toBe('professional');
    await controller.visit(session(null));
    expect(await reason()).toBe('student');
    // Le constat ne touche pas à l'activation.
    expect(view.enabled).toBe(true);
    expect((await row())?.epoch).toBe(0);
    await controller.visit(session(Date.now() - 1));
    expect(await reason()).toBe('student');
  });

  it('is on until the user turns it off, and then stays off', async () => {
    const on = async () => (await settings.view(h.users.alice)).enabled;
    expect(await row()).toBeNull();
    expect(await on()).toBe(true);
    // Déjà allumée : rien à écrire.
    await controller.enable(session(), accept);
    expect(await row()).toBeNull();

    await controller.disable(session());
    expect(await row()).toMatchObject({ enabled: false, epoch: 1 });
    await controller.disable(session());
    await controller.visit(session(Date.now() + DAY));
    expect(await on()).toBe(false);
    expect(await row()).toMatchObject({ enabled: false, epoch: 1 });

    await controller.enable(session(), accept);
    expect(await on()).toBe(true);
    expect(await row()).toMatchObject({ enabled: true, epoch: 2 });
  });

  it('dates the status from the sign-in, however often the page is opened', async () => {
    await controller.visit(session(Date.now() + DAY, DAY - 1000));
    const first = await row();
    expect(Date.now() - (first?.verifiedAt ?? 0)).toBeGreaterThan(DAY - 2000);
    await controller.visit(session(Date.now() + DAY, DAY - 1000));
    expect((await row())?.verifiedAt).toBeLessThan(Date.now() - DAY + 2000);
    // Une session sans date de connexion ne prouve rien.
    await controller.visit({
      user: { ...session(null).user, signedInAt: undefined },
    });
    expect((await row())?.verifiedProfessional).toBe(true);
  });

  it('is turned on only just after signing in to the site', async () => {
    const until = Date.now() + DAY;
    await controller.disable(session(until));
    for (const user of [
      session(until, 15 * 60_000).user,
      { ...session(until).user, signedInAt: undefined },
    ]) {
      await expect(controller.enable({ user }, accept)).rejects.toMatchObject({
        status: 403,
        response: { code: 'MCP_LOGIN_TOO_OLD' },
      });
    }
    expect(await row()).toMatchObject({ enabled: false });
    const recent = session(until, 14 * 60_000);
    expect(await controller.enable(recent, accept)).toMatchObject({
      enabled: true,
    });
    // Couper reste possible à tout moment.
    expect(await controller.disable(session(until, DAY))).toMatchObject({
      enabled: false,
    });
  });

  it('trusts a professional status for seven days, or as configured', async () => {
    const seen = async (days: number) => {
      await h.db.manager.save(McpSettings, {
        userId: h.users.alice,
        verifiedAt: Date.now() - days * DAY,
        verifiedProfessional: true,
      });
      return (await settings.view(h.users.alice)).access;
    };
    expect(await seen(6.9)).toBe('professional');
    expect(await seen(7.1)).toBe('student');
    process.env.MCP_WEB_MAX_IDLE_DAYS = '2';
    try {
      expect(await seen(1.9)).toBe('professional');
      expect(await seen(2.1)).toBe('student');
    } finally {
      delete process.env.MCP_WEB_MAX_IDLE_DAYS;
    }
  });

  it('revokes connected applications, after any write in progress', async () => {
    const { alice } = h.users;
    await controller.visit(session(Date.now() + DAY));
    // Comme après une première coupure : la coupure suivante passe à 2.
    await h.enable('alice');
    const now = Date.now();
    await h.db.manager.insert(OAuthGrant, {
      id: 1,
      userId: alice,
      epoch: 1,
      clientId: 'c',
      clientOrigin: 'recognized',
      redirectUri: 'r',
      scope: 's',
      resource: 'r',
      codeHash: 'g',
      codeChallenge: 'c',
      codeExpiresAt: now,
      createdAt: now,
      expiresAt: now,
    });
    await h.db.manager.insert(OAuthToken, {
      hash: 't',
      grantId: 1,
      kind: 'access',
      expiresAt: now,
    });

    const db = h.module.get(McpDb);
    const ctx = h.context('alice', { door: 'web', epoch: 1 });
    const order: string[] = [];
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    const write = db.write([], async (manager) => {
      await db.assertEnabled(manager, ctx);
      started();
      await new Promise((resolve) => setTimeout(resolve, 200));
      order.push('write');
    });
    await running;
    const view = await controller.disable(session());
    order.push('disabled');
    await write;
    expect(order).toEqual(['write', 'disabled']);

    expect(view).toMatchObject({ enabled: false, entitled: true });
    expect(await row()).toMatchObject({ enabled: false, epoch: 2 });
    expect(await h.db.manager.count(OAuthToken)).toBe(0);
    expect(
      await h.db.manager.findOneByOrFail(OAuthGrant, { id: 1 }),
    ).toMatchObject({
      revokedAt: expect.any(Number),
      revokeReason: 'disabled',
    });
    await expect(
      db.write([], (manager) => db.assertEnabled(manager, ctx)),
    ).rejects.toMatchObject({ code: 'MCP_DISABLED' });
  });

  it.each<[string, number, boolean | null, string, string]>([
    ['professional', 0, true, 'professional', 'professional'],
    ['student', 0, false, 'student', 'not-professional'],
    ['unknown', 0, null, 'student', 'unknown'],
    ['stale', 8, true, 'student', 'unknown'],
  ])(
    'opens to all by default, or to licences only: %s',
    async (_, days, verifiedProfessional, byDefault, strict) => {
      await h.db.manager.save(McpSettings, {
        userId: h.users.alice,
        verifiedAt: Date.now() - days * DAY,
        verifiedProfessional,
      });
      const check = async () => {
        const view = await settings.view(h.users.alice);
        return [view.entitled, view.entitlementReason, view.access];
      };
      const open = [true, byDefault, byDefault];
      try {
        for (const value of ['', 'all', 'PROFESSIONAL']) {
          process.env.MCP_ENTITLEMENT = value;
          expect(await check()).toEqual(open);
        }
        process.env.MCP_ENTITLEMENT = 'professional';
        expect(await check()).toEqual(
          strict === 'professional' ? open : [false, strict, null],
        );
        if (strict !== 'professional') {
          await expect(
            settings.enable(h.users.alice, accept),
          ).rejects.toMatchObject({
            status: 403,
            response: { code: 'MCP_NOT_ENTITLED', reason: strict },
          });
        }
      } finally {
        delete process.env.MCP_ENTITLEMENT;
      }
    },
  );

  it('keeps what the AI did private to each account', async () => {
    const epoch = await h.enable('alice');
    await h.enable('bob');
    const id = await h.addChronicle('alice', { name: 'Marche' });
    const { interventionId } = await h.module
      .get(ChronicleWriter)
      .modify(
        h.context('alice', { door: 'web', epoch }),
        { tool: 'edit_chronicle', chronicleId: id, summary: 'Renamed' },
        async (manager) => {
          await manager.update(Observation, { id }, { name: 'AI' });
          return null;
        },
      );
    const bob = { user: { id: h.users.bob as number } };
    const since = { since: 0 };
    expect((await controller.activity(session(), since)).items).toHaveLength(1);
    expect((await controller.activity(bob, since)).items).toEqual([]);
    expect((await controller.activity(bob, {})).lastId).toBe(0);
    expect(await controller.interventions(bob, {})).toEqual([]);
    expect(await controller.interventions(bob, { chronicleId: id })).toEqual(
      [],
    );
    await expect(
      controller.undo(bob, String(interventionId), {}),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      await controller.undo(session(), String(interventionId), {}),
    ).toMatchObject({
      observationId: id,
      observationName: 'Marche',
    });
  });

  it('has no desktop key', async () => {
    await expect(controller.desktopKey(session())).rejects.toMatchObject({
      status: 404,
    });
  });
});
