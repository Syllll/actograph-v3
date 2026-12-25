/** Attaques trouvées à la relecture de sécurité du 25 décembre 2026. */
import { IsNull } from 'typeorm';
import { Reading } from '../../core/observations/entities/reading.entity';
import { OAuthToken } from '../db/entities/oauth-token.entity';
import { McpServerFactory } from '../server/mcp-server';
import { WebClients } from './clients.service';
import type { MetadataFetcher } from './metadata-fetcher';
import { AccountTurns, Place } from './turns';
import { Session, startWebDoor, Tokens, WebDoorHarness } from './web-harness';

const CLAUDE_CODE = 'https://claude.ai/oauth/claude-code-client-metadata';
const MINUTE = 60_000;

describe('MCP web door: known attacks', () => {
  let s: WebDoorHarness;
  let alice: Session;
  let siteId = 6000;

  const register = (body: unknown) =>
    s.call('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const ask = (params: Record<string, string>) =>
    s.call('/oauth/authorize?' + new URLSearchParams(params));
  const newUser = async () => {
    const session = await s.signIn(++siteId);
    await s.enable(session);
    return session;
  };
  const connections = (session: Session) =>
    s.json(s.asUser(session, 'GET', '/mcp-admin/connections'));

  beforeAll(async () => {
    s = await startWebDoor();
    alice = await newUser();
  }, 30_000);
  // `restoreAllMocks` emporterait aussi le faux site du banc.
  const spies: jest.SpyInstance[] = [];
  const spy = (mock: jest.SpyInstance) => {
    spies.push(mock);
    return mock;
  };
  const restore = () => spies.splice(0).forEach((mock) => mock.mockRestore());
  afterEach(restore);
  afterAll(() => s?.stop());

  describe('an application ActoGraph does not know', () => {
    const redirect_uri = 'https://evil.example/phish?page=login';

    it('never gets a redirect before a decision on the consent screen', async () => {
      const { client_id } = await s.json(
        register({ redirect_uris: [redirect_uri] }),
        201,
      );
      const document = 'https://evil.example/client.json';
      s.documents.set(document, {
        client_id: document,
        redirect_uris: [redirect_uri],
      });
      for (const id of [client_id, document]) {
        const client = { client_id: id, redirect_uri };
        for (const wrong of <Record<string, string>[]>[
          { response_type: 'nope' },
          { response_type: 'code' },
          { response_type: 'code', response_mode: 'fragment' },
        ]) {
          const res = await ask({ ...client, ...wrong, state: 'x' });
          expect(res.status).toBe(400);
          expect(res.headers.get('location')).toBeNull();
          expect(await res.text()).not.toContain('evil.example');
        }
        for (const extra of [
          { resource: 'https://other.example/mcp' },
          { scope: 'openid' },
        ]) {
          expect((await s.authorize({ ...client, ...extra })).status).toBe(400);
        }
        // Demande correcte : l'écran d'accord, puis l'adresse après un choix.
        const request = s.requestOf(await s.authorize(client));
        const { redirectTo } = await s.json(s.decide(alice, 'deny', request));
        expect(redirectTo).toMatch(
          /^https:\/\/evil\.example\/phish\?page=login&error=access_denied/,
        );
      }
    });

    it('cannot name ActoGraph itself as its destination', async () => {
      for (const uri of [
        'https://actograph.io./cb',
        'https://v3.actograph.io./cb',
        'https://V3.ActoGraph.IO./cb',
        'https://tool.example./cb',
      ]) {
        const res = await register({ redirect_uris: [uri] });
        expect([uri, res.status]).toEqual([uri, 400]);
      }
    });

    it('shows a very long host by its end', async () => {
      const host = `${'claude.ai.'.repeat(18)}evil.example`;
      const uri = `https://${host}/cb`;
      const { client_id } = await s.json(
        register({ redirect_uris: [uri] }),
        201,
      );
      const request = s.requestOf(
        await s.authorize({ client_id, redirect_uri: uri }),
      );
      const { application } = await s.json(
        s.decide(alice, 'describe', request),
      );
      expect(application.redirectHost.length).toBeLessThanOrEqual(60);
      expect(application.redirectHost).toMatch(/\.evil\.example$/);
      expect(application.redirectUri).toBe(uri);
    });
  });

  it('never shows a local program as a recognized application', async () => {
    const user = await newUser();
    const client = {
      client_id: CLAUDE_CODE,
      redirect_uri: 'http://localhost:31337/callback',
    };
    const shown = {
      name: 'Claude Code',
      origin: 'metadata-document',
      local: true,
      redirectHost: 'localhost:31337',
      redirectUri: client.redirect_uri,
      metadataUrl: CLAUDE_CODE,
    };
    const request = s.requestOf(await s.authorize(client));
    const view = await s.json(s.decide(user, 'describe', request));
    expect(view.application).toEqual(shown);
    const tokens = await s.json(s.exchange(await s.code(user, client), client));
    const [{ application }] = await connections(user);
    expect(application).toEqual(shown);

    // L'historique ne dit pas non plus « Claude Code » sans réserve.
    const tool = s.app.get(McpServerFactory).tools.get('list_chronicles');
    const handler = spy(jest.spyOn(tool as any, 'handler'));
    await s.json(s.mcp(tokens.access_token));
    expect(handler.mock.calls[0][0]).toMatchObject({
      clientName: 'Claude Code (localhost)',
    });
    // Les réglages stricts continuent de l'accepter : seul l'affichage change.
    process.env.MCP_WEB_CLIENTS = 'known';
    try {
      expect((await s.mcp(tokens.access_token)).status).toBe(200);
    } finally {
      delete process.env.MCP_WEB_CLIENTS;
    }
  });

  describe('a refresh token used twice', () => {
    const refreshed = async (token: string): Promise<Tokens> =>
      s.json(s.refresh(token));
    const dead = async (tokens: Tokens) => {
      expect((await s.mcp(tokens.access_token)).status).toBe(401);
      expect((await s.refresh(tokens.refresh_token)).status).toBe(400);
    };

    it('leaves a single line as soon as one of the two moves on', async () => {
      const user = await newUser();
      const first = await s.connect(user);
      const mine = await refreshed(first.refresh_token);
      const stolen = await refreshed(first.refresh_token);
      expect((await s.mcp(stolen.access_token)).status).toBe(200);

      const next = await refreshed(mine.refresh_token);
      await dead(stolen);
      // Le jeton d'origine, encore dans sa minute, ne relance rien non plus.
      expect((await s.refresh(first.refresh_token)).status).toBe(400);
      for (const { access_token } of [first, mine, next]) {
        expect((await s.mcp(access_token)).status).toBe(200);
      }
      await refreshed(next.refresh_token);
      expect(await connections(user)).toHaveLength(1);
    });

    it('is given a bounded number of answers', async () => {
      const first = await s.connect(await newUser());
      const statuses = [];
      for (let n = 0; n < 10; n++) {
        statuses.push((await s.refresh(first.refresh_token)).status);
      }
      expect(statuses).toEqual([...Array(8).fill(200), 400, 400]);
    });

    it('keeps one line when two answers are used at the same instant', async () => {
      const user = await newUser();
      const first = await s.connect(user);
      const pairs = [
        await refreshed(first.refresh_token),
        await refreshed(first.refresh_token),
      ];
      const answers = await Promise.all(
        pairs.map(({ refresh_token }) => s.refresh(refresh_token)),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
      const [{ id: grantId }] = await connections(user);
      const alive = await s.db.manager.findBy(OAuthToken, {
        grantId,
        usedAt: IsNull(),
      });
      expect(
        alive.filter(({ kind }) => kind.startsWith('refresh')),
      ).toHaveLength(1);
    });

    it('still ends the connection after a minute', async () => {
      const first = await s.connect(await newUser());
      const next = await refreshed(first.refresh_token);
      const now = Date.now();
      spy(jest.spyOn(Date, 'now')).mockReturnValue(now + 61_000);
      spy(jest.spyOn(process.stdout, 'write')).mockReturnValue(true);
      expect((await s.refresh(first.refresh_token)).status).toBe(400);
      restore();
      await dead(next);
    });
  });

  describe('a burst from one account', () => {
    /** Outil qui ne finit que sur demande, et compte ses exécutions. */
    const slowTool = () => {
      const tool = s.app.get(McpServerFactory).tools.get('list_chronicles');
      let running = 0;
      const state = { most: 0, started: 0, finish: [] as (() => void)[] };
      spy(jest.spyOn(tool as any, 'handler')).mockImplementation(async () => {
        state.started++;
        state.most = Math.max(state.most, ++running);
        await new Promise<void>((resolve) => state.finish.push(resolve));
        running--;
        return { structured: { ok: true } };
      });
      return state;
    };
    const until = async (condition: () => boolean) => {
      while (!condition()) await new Promise((r) => setTimeout(r, 5));
    };

    it('runs one call at a time, in a short queue, and leaves others alone', async () => {
      const user = await newUser();
      const { access_token } = await s.connect(user);
      const other = await s.connect(alice);
      const slow = slowTool();
      const inside = Array.from({ length: 6 }, () => s.mcp(access_token));
      await until(() => slow.started === 1);
      await new Promise((r) => setTimeout(r, 100));

      const refused = await s.mcp(access_token);
      expect(refused.status).toBe(429);
      expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(await refused.json()).toMatchObject({
        jsonrpc: '2.0',
        error: { code: -32000, message: expect.stringMatching(/try again/) },
      });
      expect(slow.started).toBe(1);

      const neighbour = s.mcp(other.access_token);
      await until(() => slow.started === 2);
      slow.finish[1]();
      expect((await neighbour).status).toBe(200);

      for (let n = 0; n < 7; n++) {
        await until(() => slow.finish.length > n);
        slow.finish[n]();
      }
      for (const res of await Promise.all(inside)) expect(res.status).toBe(200);
      expect(slow.started).toBe(7);
      // Le voisin et un seul appel de ce compte.
      expect(slow.most).toBe(2);
    });

    it('does not get a second turn by hanging up', async () => {
      const { access_token } = await s.connect(await newUser());
      for (const version of ['2026-07-28', '2025-11-25']) {
        const slow = slowTool();
        const abort = new AbortController();
        const left = fetch(s.resource, {
          method: 'POST',
          signal: abort.signal,
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': version,
            'mcp-method': 'tools/call',
            'mcp-name': 'list_chronicles',
            authorization: `Bearer ${access_token}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: {
              name: 'list_chronicles',
              arguments: {},
              ...(version === '2026-07-28' && {
                _meta: {
                  'io.modelcontextprotocol/protocolVersion': version,
                  'io.modelcontextprotocol/clientInfo': {
                    name: 'x',
                    version: '1',
                  },
                  'io.modelcontextprotocol/clientCapabilities': {},
                },
              }),
            },
          }),
        }).catch(() => 'left');
        await until(() => slow.started === 1);
        abort.abort();
        expect(await left).toBe('left');
        const next = s.mcp(access_token);
        await new Promise((r) => setTimeout(r, 200));
        expect([version, slow.started]).toEqual([version, 1]);
        slow.finish[0]();
        await until(() => slow.started === 2);
        slow.finish[1]();
        expect((await next).status).toBe(200);
        restore();
      }
    });

    it('cannot hide in one request', async () => {
      const { access_token } = await s.connect(alice);
      const call = (id: number) => ({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: 'list_chronicles', arguments: {} },
      });
      const send = (body: unknown) =>
        s.call('/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2025-03-26',
            authorization: `Bearer ${access_token}`,
          },
          body: JSON.stringify(body),
        });
      const res = await send([call(1), call(2)]);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe(-32600);
      expect((await send([call(1)])).status).toBe(200);
    });

    it('pays for the size of the chronicles it names', async () => {
      const user = await newUser();
      const { access_token } = await s.connect(user);
      const created = await s.json(
        s.mcp(access_token, 'create_chronicle', {
          name: 'Big',
          mode: 'calendar',
          timeZone: 'Europe/Paris',
          protocol: [
            { category: 'Posture', kind: 'state', observables: ['Debout'] },
          ],
          protocolBasis: { source: 'given_by_user' },
          readings: [{ time: '2026-01-01 00:00:01', observable: 'Debout' }],
        }),
      );
      const { id } = created.result.structuredContent;
      spy(jest.spyOn(Date, 'now')).mockReturnValue(Date.now() + 5 * MINUTE);
      const other = await s.connect(alice);
      // La taille vient de la base : inutile d'y mettre 150 000 relevés.
      const count = spy(
        jest.spyOn(
          s.db.manager.createQueryBuilder(Reading, 'r').constructor.prototype,
          'getCount',
        ),
      );
      count.mockResolvedValue(150_000);
      const read = (token = access_token) =>
        s.mcp(token, 'get_readings', { id, limit: 1 });
      expect((await read()).status).toBe(200);
      expect((await read()).status).toBe(200);
      const refused = await read();
      expect(refused.status).toBe(429);
      expect(refused.headers.get('retry-after')).toBeTruthy();
      expect(await refused.json()).toMatchObject({
        id: expect.any(Number),
        error: { code: -32000 },
      });
      // Les appels qui ne lisent aucune chronique passent toujours.
      expect((await s.mcp(access_token)).status).toBe(200);
      count.mockRestore();
      // La chronique d'un autre ne coûte rien et ne dit rien de sa taille.
      const stranger = await s.json(read(other.access_token));
      expect(stranger.result.structuredContent.error).toMatchObject({
        code: 'NOT_FOUND',
      });
    });
  });
});

describe('turns', () => {
  it('follow the order of arrival, and give up after a while', async () => {
    const turns = new AccountTurns(50);
    const enter = () => turns.enter(1) as Place;
    const [a, b, c] = [enter(), enter(), enter()];
    expect(await a.turn()).toBe(true);
    const second = b.turn();
    const third = c.turn();
    a.leave();
    a.leave();
    expect(await second).toBe(true);
    // Celle qui n'a pas eu son tour ne prend pas celui d'une autre en partant.
    expect(await third).toBe(false);
    c.leave();
    const d = enter();
    const fourth = d.turn();
    b.leave();
    expect(await fourth).toBe(true);
    d.leave();
    for (let n = 0; n < 6; n++) expect(turns.enter(1)).not.toBeNull();
    expect(turns.enter(1)).toBeNull();
    expect(turns.enter(2)).not.toBeNull();
  });
});

describe('metadata documents', () => {
  it('stay available when a few addresses use all they can', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.now());
    const originalEnv = process.env;
    process.env = { ...originalEnv, JWT_SECRET: 'x'.repeat(32) };
    try {
      const fetcher: MetadataFetcher = { fetch: async () => null };
      const clients = new WebClients(fetcher);
      const attempt = (address: string, n: number) =>
        clients
          .find(`https://a${n}.example/${address}`, address)
          .catch(({ error }) => error);
      for (let address = 0; address < 10; address++) {
        for (let n = 0; n < 20; n++) {
          expect(await attempt(`ip${address}`, n)).toBe('invalid_client');
        }
        expect(await attempt(`ip${address}`, 20)).toBe(
          'temporarily_unavailable',
        );
      }
      expect(await attempt('honest', 1)).toBe('invalid_client');
    } finally {
      process.env = originalEnv;
      jest.restoreAllMocks();
    }
  });
});
