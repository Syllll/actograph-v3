import { ObservationModeEnum } from '@actograph/core';
import { Observation } from '../../core/observations/entities/observation.entity';
import { WebAccountService } from '../../core/security/services/web-account.service';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { OAuthToken } from '../db/entities/oauth-token.entity';
import { OAuthUsedRequest } from '../db/entities/oauth-used-request.entity';
import { McpDb } from '../db/mcp-db';
import { ChronicleWriter } from '../domain/write/chronicle-writer';
import { WebGrants } from './grants.service';
import { WebDoorPurge } from './purge';
import { AccountTurns } from './turns';
import { Session, startWebDoor, Tokens, WebDoorHarness } from './web-harness';

const DAY = 86_400_000;

describe('MCP web door: cutting the access', () => {
  let s: WebDoorHarness;
  let siteId = 2000;
  let user: Session;
  let tokens: Tokens;

  beforeAll(async () => {
    s = await startWebDoor();
  }, 30_000);
  beforeEach(async () => {
    user = await s.signIn(++siteId);
    await s.enable(user);
    tokens = await s.connect(user);
    expect(await status()).toBe(200);
  });
  afterEach(() => {
    jest.spyOn(Date, 'now').mockRestore();
    delete process.env.MCP_WEB_CLIENTS;
    delete process.env.MCP_ENTITLEMENT;
  });
  afterAll(() => s?.stop());

  const status = async (token = tokens.access_token) =>
    (await s.mcp(token)).status;
  const refreshError = async () => {
    const res = await s.refresh(tokens.refresh_token);
    return res.status === 200 ? null : (await res.json()).error;
  };
  const update = (sql: string) => s.db.query(sql);
  const connections = (session = user) =>
    s.json(s.asUser(session, 'GET', '/mcp-admin/connections'));
  /** Ni l'appel, ni le renouvellement, ni une réactivation. */
  const deadForGood = async () => {
    expect(await status()).toBe(401);
    expect(await refreshError()).toBe('invalid_grant');
    await s.enable(await s.signIn(user.siteId));
    expect(await status()).toBe(401);
    expect(await refreshError()).toBe('invalid_grant');
  };

  it('follows the switch in the preferences, and never comes back', async () => {
    const pending = await s.code(user);
    await s.disable(user);
    expect(await connections()).toEqual([]);
    const res = await s.exchange(pending);
    expect((await res.json()).error).toBe('invalid_grant');
    await deadForGood();
  });

  it('follows the epoch, whatever the rows say', async () => {
    await s.db.manager.increment(
      McpSettings,
      { userId: user.userId },
      'epoch',
      1,
    );
    expect(await status()).toBe(401);
    expect(await refreshError()).toBe('invalid_grant');
  });

  it('removes one connection, of this account only', async () => {
    const other = await s.connect(user);
    const [last, first] = await connections();
    expect(last).toEqual({
      id: expect.any(Number),
      application: expect.objectContaining({ name: 'Claude' }),
      createdAt: expect.any(Number),
      lastUsedAt: null,
      expiresAt: last.createdAt + 30 * DAY,
      isNew: true,
    });
    expect(first.lastUsedAt).toEqual(expect.any(Number));
    const stranger = await s.signIn(++siteId);
    await s.enable(stranger);
    const remove = async (session: Session, id: number | string) =>
      (await s.asUser(session, 'DELETE', `/mcp-admin/connections/${id}`))
        .status;
    expect(await connections(stranger)).toEqual([]);
    expect(await remove(stranger, first.id)).toBe(404);
    expect(await remove(user, 999_999)).toBe(404);
    expect(await remove(user, 'x')).toBe(400);
    expect(await status()).toBe(200);
    expect(await remove(user, first.id)).toBe(204);
    expect(await remove(user, first.id)).toBe(404);
    expect(await connections()).toHaveLength(1);
    expect(await status(other.access_token)).toBe(200);
    await deadForGood();
  });

  it('stops a disabled account, even reactivated later', async () => {
    const set = (on: boolean) =>
      update(
        `UPDATE "user-jwt" SET activated = ${on ? 'TRUE' : 'FALSE'}
         WHERE id = (SELECT "userJwtId" FROM users WHERE id = ${user.userId})`,
      );
    await set(false);
    expect(await status()).toBe(401);
    await set(true);
    await deadForGood();
  });

  /** Niveau que la porte donne à l'appel suivant. */
  const level = async () => {
    const found = await s.module
      .get(WebGrants)
      .authenticate(tokens.access_token);
    return 'ctx' in found ? found.ctx.access : found.refusal;
  };
  const visit = async (professionalUntil: number | null | undefined) => {
    s.professional.set(user.siteId, professionalUntil);
    const session = await s.signIn(user.siteId);
    await s.json(s.asUser(session, 'POST', '/mcp-admin/visit'));
  };

  it('falls to student level when the site no longer sees a licence', async () => {
    expect(await level()).toBe('professional');
    await visit(null);
    expect(await status()).toBe(200);
    expect(await level()).toBe('student');
    // Site injoignable : ne rend pas la licence.
    await visit(undefined);
    expect(await level()).toBe('student');
  });

  it('stops without a licence on a licences-only server', async () => {
    process.env.MCP_ENTITLEMENT = 'professional';
    await visit(null);
    const res = await s.mcp(tokens.access_token);
    expect(res.status).toBe(403);
    expect(res.headers.get('www-authenticate')).toBeNull();
    expect((await res.json()).error).toBe('not_entitled');
    await visit(undefined);
    expect(await status()).toBe(403);
  });

  it('sleeps after seven days without signing in, whatever is opened', async () => {
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now');
    // Ouvrir la page dans une session en cours ne repousse rien.
    clock.mockReturnValue(now + 50 * 60_000);
    await s.json(s.asUser(user, 'POST', '/mcp-admin/visit'));
    const { verifiedAt } = await s.db.manager.findOneByOrFail(McpSettings, {
      userId: user.userId,
    });
    expect(verifiedAt).toBeLessThanOrEqual(now);
    clock.mockReturnValue(now + 7 * DAY + 60_000);
    // Le renouvellement passe, pour reprendre plus tard, mais n'ouvre rien, même
    // sur un serveur ouvert à tous les comptes.
    tokens = await s.json(s.refresh(tokens.refresh_token));
    const res = await s.mcp(tokens.access_token);
    expect([res.status, (await res.json()).error]).toEqual([
      403,
      'sign_in_required',
    ]);
    const back = await s.signIn(user.siteId);
    // La licence, vue il y a trop longtemps, attend d'être constatée à nouveau.
    expect([await status(), await level()]).toEqual([200, 'student']);
    await s.json(s.asUser(back, 'POST', '/mcp-admin/visit'));
    expect(await level()).toBe('professional');
  });

  it('closes to unknown applications when the server says so', async () => {
    const client = {
      client_id: 'https://app.example/client.json',
      redirect_uri: 'https://app.example/cb',
    };
    s.documents.set(client.client_id, {
      client_id: client.client_id,
      redirect_uris: [client.redirect_uri],
    });
    const unknown = await s.json(
      s.exchange(await s.code(user, client), client),
    );
    const request = s.requestOf(await s.authorize(client));
    expect(await status(unknown.access_token)).toBe(200);
    const register = (redirect_uris: string[]) =>
      s.call('/oauth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ redirect_uris }),
      });

    process.env.MCP_WEB_CLIENTS = 'known';
    const fetched = s.fetched.length;
    expect(await status(unknown.access_token)).toBe(401);
    expect(
      (await s.refresh(unknown.refresh_token, { client_id: client.client_id }))
        .status,
    ).toBe(400);
    expect((await s.authorize(client)).status).toBe(400);
    expect(
      (await s.authorize({ client_id: 'https://new.example/c' })).status,
    ).toBe(400);
    expect((await s.decide(user, 'approve', request)).status).toBe(400);
    expect((await register([client.redirect_uri])).status).toBe(400);
    expect(s.fetched).toHaveLength(fetched);
    expect(await status()).toBe(200);
    const mistral =
      'https://callback.mistral.ai/v1/integrations_auth/oauth2_callback';
    expect((await register([mistral])).status).toBe(201);
    // Une faute de frappe vaut le réglage strict.
    process.env.MCP_WEB_CLIENTS = 'opened';
    expect((await s.authorize(client)).status).toBe(400);
  });

  describe('a write already running', () => {
    const chronicle = async () => {
      const { id } = await s.db.manager.save(
        s.db.manager.create(Observation, {
          name: 'Avant',
          mode: ObservationModeEnum.Calendar,
          user: { id: user.userId },
        }),
      );
      return id;
    };
    const name = async (id: number) =>
      (await s.db.manager.findOneByOrFail(Observation, { id })).name;
    const context = async () => {
      const found = await s.app
        .get(WebGrants)
        .authenticate(tokens.access_token);
      if (!('ctx' in found)) throw new Error('refused');
      return found.ctx;
    };
    const rename = async (id: number, ctx: any) =>
      s.app
        .get(ChronicleWriter)
        .modify(
          ctx,
          { tool: 'edit_chronicle', chronicleId: id, summary: 'x' },
          async (manager) => {
            await manager.update(Observation, { id }, { name: 'Après' });
            return null;
          },
        );

    it.each<[string, () => Promise<unknown>]>([
      ['the feature is turned off', () => s.disable(user)],
      [
        'the connection is deleted',
        async () => {
          const [{ id }] = await connections();
          await s.asUser(user, 'DELETE', `/mcp-admin/connections/${id}`);
        },
      ],
    ])('does not go through once %s', async (_, cut) => {
      const id = await chronicle();
      // Contrôlée à l'entrée, l'écriture n'a pas encore commencé.
      const ctx = await context();
      await cut();
      await expect(rename(id, ctx)).rejects.toMatchObject({
        code: 'MCP_DISABLED',
      });
      expect(await name(id)).toBe('Avant');
    });

    it('is waited for when a connection is deleted', async () => {
      const ctx = await context();
      const db = s.app.get(McpDb);
      const [{ id }] = await connections();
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
      await s.asUser(user, 'DELETE', `/mcp-admin/connections/${id}`);
      order.push('deleted');
      await write;
      expect(order).toEqual(['write', 'deleted']);
    });
  });

  it.each<[string, () => Promise<unknown>]>([
    ['the feature is turned off', () => s.disable(user)],
    [
      'the connection is deleted',
      async () => {
        const [{ id }] = await connections();
        await s.asUser(user, 'DELETE', `/mcp-admin/connections/${id}`);
      },
    ],
  ])('stops a read that was waiting for its turn once %s', async (_, cut) => {
    const { enter } = AccountTurns.prototype;
    const waited = jest
      .spyOn(AccountTurns.prototype, 'enter')
      .mockImplementation(function (this: AccountTurns, account) {
        const place = enter.call(this, account);
        return (
          place && {
            ...place,
            // Contrôlée à l'entrée, la lecture attend encore son tour.
            turn: async () => {
              const mine = await place.turn();
              await cut();
              return mine;
            },
          }
        );
      });
    try {
      expect(await status()).toBe(401);
    } finally {
      waited.mockRestore();
    }
  });

  it('gives no access when the approval races with the switch', async () => {
    for (let n = 0; n < 5; n++) {
      const request = s.requestOf(await s.authorize());
      await Promise.all([
        s.decide(user, 'approve', request),
        s.asUser(user, 'POST', '/mcp-admin/disable'),
      ]);
      const alive = await s.db.manager
        .createQueryBuilder(OAuthGrant, 'g')
        .where('g.userId = :id AND g.revokedAt IS NULL', { id: user.userId })
        .getCount();
      expect(alive).toBe(0);
      await s.enable(user);
    }
  });

  it('points out a new connection until a later sign-in has shown it', async () => {
    const isNew = async (session: Session) =>
      (await connections(session)).map((c: { isNew: boolean }) => c.isNew);
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now');
    // La session qui a donné l'accord ne peut pas effacer l'avis.
    expect(await isNew(user)).toEqual([true]);
    expect(await isNew(user)).toEqual([true]);
    clock.mockReturnValue(now + 3_600_000);
    const later = await s.signIn(user.siteId);
    expect(await isNew(later)).toEqual([true]);
    clock.mockReturnValue(now + 7_200_000);
    const last = await s.signIn(user.siteId);
    expect(await isNew(last)).toEqual([false]);
  });

  it('points out a connection made after the feature was turned on again', async () => {
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now');
    clock.mockReturnValue(now + 3_600_000);
    const later = await s.signIn(user.siteId);
    // L'ancienne connexion a été vue, puis coupée avec le reste.
    clock.mockReturnValue(now + 7_200_000);
    const thief = await s.signIn(user.siteId);
    await connections(thief);
    await s.disable(thief);
    const { enabledAt } = await s.enable(thief);
    expect(enabledAt).toBe(now + 7_200_000);
    await s.connect(thief);
    expect(await connections(thief)).toMatchObject([{ isNew: true }]);
    clock.mockReturnValue(now + 10_800_000);
    const owner = await s.signIn(later.siteId);
    expect(await connections(owner)).toMatchObject([
      { isNew: true, createdAt: now + 7_200_000 },
    ]);
    expect(
      await s.json(s.asUser(owner, 'GET', '/mcp-admin/settings')),
    ).toMatchObject({ enabled: true, enabledAt: now + 7_200_000 });
  });

  it('leaves nothing after the account is erased, or expired', async () => {
    const own = async () =>
      [
        await s.db.manager.countBy(OAuthGrant, { userId: user.userId }),
        await s.db.manager.countBy(OAuthUsedRequest, { userId: user.userId }),
        (
          await s.db.manager
            .createQueryBuilder(OAuthToken, 't')
            .innerJoin('t.grant', 'g')
            .where('g.userId = :id', { id: user.userId })
            .getMany()
        ).length,
      ] as const;
    expect(await own()).toEqual([1, 1, 2]);
    const unused = await s.code(user);
    expect(unused.code).toBeTruthy();
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now');
    const purge = s.app.get(WebDoorPurge);
    await purge.run();
    expect(await own()).toEqual([2, 2, 2]);
    // Demandes, code jamais échangé et jeton d'accès ; pas la connexion.
    clock.mockReturnValue(now + 3 * 3_600_000);
    await purge.run();
    expect(await own()).toEqual([1, 0, 1]);
    clock.mockReturnValue(now + 31 * DAY);
    await purge.run();
    expect(await own()).toEqual([0, 0, 0]);

    clock.mockReturnValue(now);
    const again = await s.connect(user);
    expect(await own()).toEqual([1, 1, 2]);
    await s.json(s.asUser(user, 'DELETE', '/users/current'), 204);
    expect(await own()).toEqual([0, 0, 0]);
    expect(await status(again.access_token)).toBe(401);
  });

  it('is erased with an inactive account, used by an AI or not', async () => {
    const now = Date.now();
    await update(
      `UPDATE web_identities SET "lastLoginAt" = ${now - 40 * DAY}
       WHERE "userId" = ${user.userId}`,
    );
    expect(await s.app.get(WebAccountService).purge(30, now)).toBe(1);
    expect(
      await s.db.manager.countBy(OAuthGrant, { userId: user.userId }),
    ).toBe(0);
    expect(await status()).toBe(401);
  });
});
