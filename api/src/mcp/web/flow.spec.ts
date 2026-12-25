import { RouteInfo, listRoutes } from './route-list';
import { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { OAuthToken } from '../db/entities/oauth-token.entity';
import { OAuthUsedRequest } from '../db/entities/oauth-used-request.entity';
import { sha256 } from './seal';
import {
  CLAUDE,
  pkce,
  Session,
  startWebDoor,
  WebDoorHarness,
} from './web-harness';

const MISTRAL =
  'https://callback.mistral.ai/v1/integrations_auth/oauth2_callback';
const CLAUDE_CODE = 'https://claude.ai/oauth/claude-code-client-metadata';
const MINUTE = 60_000;

describe('MCP web door: OAuth flow', () => {
  let s: WebDoorHarness;
  let alice: Session;
  let bob: Session;
  let siteId = 1000;
  /** Compte neuf, fonction activée : aucun état partagé entre les tests. */
  const newUser = async () => {
    const session = await s.signIn(++siteId);
    await s.enable(session);
    return session;
  };
  const refused = async (
    response: Promise<Response>,
    status: number,
    error: string,
  ) => {
    const res = await response;
    expect([res.status, (await res.json()).error]).toEqual([status, error]);
  };
  const counts = () =>
    Promise.all(
      [OAuthGrant, OAuthToken, OAuthUsedRequest].map((entity) =>
        s.db.manager.count(entity),
      ),
    );
  const register = (body: unknown) =>
    s.call('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    s = await startWebDoor();
    alice = await newUser();
    bob = await newUser();
  }, 30_000);
  afterEach(() => jest.spyOn(Date, 'now').mockRestore());
  afterAll(() => s?.stop());

  /** Décale l'horloge de tout le processus. */
  const at = (time: number) => jest.spyOn(Date, 'now').mockReturnValue(time);

  it('leads a scripted client from the first 401 to a tool call', async () => {
    const first = await s.mcp();
    expect(first.status).toBe(401);
    const challenge = first.headers.get('www-authenticate') ?? '';
    const url = /resource_metadata="([^"]+)"/.exec(challenge)?.[1] ?? '';
    expect(url).toBe(
      `${s.origin}/.well-known/oauth-protected-resource/api/mcp`,
    );
    expect(challenge).toContain('scope="mcp"');
    const resource = await s.json(fetch(url));
    expect(resource).toMatchObject({
      resource: `${s.api}/mcp`,
      authorization_servers: [s.api],
    });
    const server = await s.json(
      fetch(`${s.origin}/.well-known/oauth-authorization-server/api`),
    );
    expect(server).toMatchObject({
      issuer: s.api,
      registration_endpoint: `${s.api}/oauth/register`,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
    for (const name of [
      'oauth-protected-resource',
      'oauth-authorization-server',
    ]) {
      await s.json(s.call(`/.well-known/${name}`));
    }

    const given = await s.code(alice);
    expect(given.back.origin + given.back.pathname).toBe(CLAUDE.redirect_uri);
    expect(given.back.searchParams.get('iss')).toBe(server.issuer);
    expect(given.back.searchParams.get('state')).toBe('st');
    const tokens = await s.json(s.exchange(given));
    expect(tokens).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'mcp',
      access_token: expect.stringMatching(/^agw_at_[\w-]{43}$/),
      refresh_token: expect.stringMatching(/^agw_rt_[\w-]{43}$/),
    });
    const answer = await s.json(s.mcp(tokens.access_token));
    expect(answer.result.structuredContent).toMatchObject({ source: 'web' });

    const next = await s.json(s.refresh(tokens.refresh_token));
    // L'ancien jeton d'accès sert encore les appels en parallèle.
    expect((await s.mcp(tokens.access_token)).status).toBe(200);
    expect((await s.mcp(next.access_token)).status).toBe(200);
    await s.json(
      s.form('/oauth/revoke', {
        token: next.refresh_token,
        client_id: CLAUDE.client_id,
      }),
    );
    expect((await s.mcp(tokens.access_token)).status).toBe(401);
    expect((await s.mcp(next.access_token)).status).toBe(401);
    await refused(s.refresh(next.refresh_token), 400, 'invalid_grant');
  });

  it('serves both protocol eras, POST only', async () => {
    const { access_token: token } = await s.connect(alice);
    const legacy = await s.json(
      s.call('/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-11-25',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    );
    expect(legacy.result.tools.length).toBeGreaterThan(5);
    const headers = { authorization: `Bearer ${token}` };
    expect((await s.call('/mcp', { headers })).status).toBe(405);
    expect((await s.call('/mcp', { method: 'DELETE', headers })).status).toBe(
      405,
    );
    // Sans jeton, aucune méthode ni écriture de l'adresse ne passe.
    for (const [method, path] of [
      ['GET', '/mcp'],
      ['POST', '/mcp/'],
      ['POST', '/MCP'],
      ['DELETE', '/mcp'],
    ]) {
      const res = await s.call(path, { method });
      expect([method, path, res.status]).toEqual([method, path, 401]);
    }
  });

  it('never redirects to an address that is not proven', async () => {
    const variants = [
      'https://evil.example/cb',
      CLAUDE.redirect_uri + '/',
      CLAUDE.redirect_uri + '?x=1',
      CLAUDE.redirect_uri + '/../x',
      'https://claude.ai.evil.example/api/mcp/auth_callback',
      'https://claude.ai@evil.example/api/mcp/auth_callback',
      'http://claude.ai/api/mcp/auth_callback',
      'HTTPS://CLAUDE.AI/api/mcp/auth_callback',
      'http://localhost:1/callback',
      undefined,
    ];
    for (const redirect_uri of variants) {
      const res = await s.authorize({ redirect_uri });
      expect([redirect_uri, res.status]).toEqual([redirect_uri, 400]);
      expect(res.headers.get('location')).toBeNull();
    }
    const twice = await s.call(
      '/oauth/authorize?' +
        new URLSearchParams([
          ['client_id', CLAUDE.client_id],
          ['redirect_uri', CLAUDE.redirect_uri],
          ['redirect_uri', 'https://evil.example'],
        ]),
    );
    expect(twice.status).toBe(400);
  });

  it('lets only the port of a local address vary', async () => {
    for (const redirect_uri of [
      'http://localhost:3118/callback',
      'http://127.0.0.1:50000/callback',
    ]) {
      const res = await s.authorize({ client_id: CLAUDE_CODE, redirect_uri });
      expect(res.status).toBe(302);
    }
    for (const redirect_uri of [
      'http://localhost:3118/other',
      'https://localhost:3118/callback',
      'http://127.0.0.2:1/callback',
      'http://[::1]:1/callback',
      'http://localhost:1@evil.example/callback',
      'http://localhost.evil.example/callback',
      'http://localhost:1/callback#x',
      'http://localhost:99999/callback',
      'http://localhost:1/callback?a=b',
    ]) {
      const res = await s.authorize({ client_id: CLAUDE_CODE, redirect_uri });
      expect([redirect_uri, res.status]).toEqual([redirect_uri, 400]);
    }
  });

  it('refuses a request without PKCE S256, and tells the application', async () => {
    for (const extra of [
      { code_challenge: undefined, code_challenge_method: undefined },
      { code_challenge_method: 'plain' },
      { code_challenge_method: undefined },
      { code_challenge: 'short' },
      { response_mode: 'fragment' },
    ]) {
      const res = await s.authorize(extra);
      const back = new URL(res.headers.get('location') ?? '');
      expect(back.origin).toBe('https://claude.ai');
      expect(back.searchParams.get('error')).toBe('invalid_request');
      expect(back.searchParams.get('iss')).toBe(s.issuer);
      expect(back.searchParams.get('state')).toBe('st');
    }
    const error = async (extra: Record<string, string>) =>
      new URL(
        (await s.authorize(extra)).headers.get('location') ?? '',
      ).searchParams.get('error');
    expect(await error({ response_type: 'token' })).toBe(
      'unsupported_response_type',
    );
    expect(await error({ scope: 'openid' })).toBe('invalid_scope');
    expect((await s.authorize({ state: 'x'.repeat(4097) })).status).toBe(400);
    const given = await s.code(alice);
    await refused(
      s.exchange({ code: given.code, verifier: '' }),
      400,
      'invalid_grant',
    );
  });

  it('spends a code on the first try, right or wrong', async () => {
    const wrong = await s.code(alice);
    await refused(
      s.exchange({ code: wrong.code, verifier: 'x'.repeat(43) }),
      400,
      'invalid_grant',
    );
    await refused(s.exchange(wrong), 400, 'invalid_grant');

    const given = await s.code(alice);
    const tokens = await s.json(s.exchange(given));
    expect((await s.mcp(tokens.access_token)).status).toBe(200);
    // Rejoué : ce que le code avait donné est repris, bien que la demande échoue.
    await refused(s.exchange(given), 400, 'invalid_grant');
    expect((await s.mcp(tokens.access_token)).status).toBe(401);
    await refused(s.refresh(tokens.refresh_token), 400, 'invalid_grant');
  });

  it('gives at most one success to simultaneous exchanges', async () => {
    const given = await s.code(alice);
    const all = await Promise.all(
      Array.from({ length: 8 }, () => s.exchange(given)),
    );
    expect(all.filter(({ status }) => status === 200)).toHaveLength(1);
    const winner = await all.find(({ status }) => status === 200)?.json();
    // Les sept autres ont signalé un code rejoué.
    expect((await s.mcp(winner.access_token)).status).toBe(401);
  });

  it('binds a code to its application and its redirect address', async () => {
    await refused(
      s.exchange(await s.code(alice), { client_id: 'dcr-mistral' }),
      400,
      'invalid_grant',
    );
    await refused(
      s.exchange(await s.code(alice), { redirect_uri: MISTRAL }),
      400,
      'invalid_grant',
    );
  });

  it('ends codes, access tokens and connections on time', async () => {
    const now = Date.now();
    const given = await s.code(alice);
    at(now + 61_000);
    await refused(s.exchange(given), 400, 'invalid_grant');
    at(now);
    let tokens = await s.connect(alice);
    at(now + 60 * MINUTE + 1000);
    expect((await s.mcp(tokens.access_token)).status).toBe(401);
    tokens = await s.json(s.refresh(tokens.refresh_token));
    expect((await s.mcp(tokens.access_token)).status).toBe(200);
    // Le renouvellement ne repousse pas la fin de l'accord : 30 jours.
    at(now + 30 * 86_400_000 - 10 * MINUTE);
    const last = await s.json(s.refresh(tokens.refresh_token));
    expect(last.expires_in).toBeLessThanOrEqual(10 * 60);
    at(now + 30 * 86_400_000 + 1000);
    expect((await s.mcp(last.access_token)).status).toBe(401);
    await refused(s.refresh(last.refresh_token), 400, 'invalid_grant');
  });

  it('tolerates an honest retry for a minute, then revokes everything', async () => {
    const now = Date.now();
    at(now);
    const tokens = await s.connect(alice);
    const parallel = await Promise.all(
      Array.from({ length: 6 }, () => s.refresh(tokens.refresh_token)),
    );
    expect(parallel.map(({ status }) => status)).toEqual(Array(6).fill(200));
    const pairs = await Promise.all(parallel.map((res) => res.json()));
    expect(new Set(pairs.map((p) => p.refresh_token)).size).toBe(6);
    for (const { access_token } of pairs) {
      expect((await s.mcp(access_token)).status).toBe(200);
    }
    at(now + 59_000);
    const late = await s.json(s.refresh(tokens.refresh_token));
    const log = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    at(now + 61_000);
    await refused(s.refresh(tokens.refresh_token), 400, 'invalid_grant');
    log.mockRestore();
    for (const { access_token, refresh_token } of [...pairs, late]) {
      expect((await s.mcp(access_token)).status).toBe(401);
      await refused(s.refresh(refresh_token), 400, 'invalid_grant');
    }
  });

  it('keeps token kinds and applications apart', async () => {
    const tokens = await s.connect(alice);
    await refused(
      s.refresh(tokens.refresh_token, { client_id: 'dcr-mistral' }),
      400,
      'invalid_grant',
    );
    await refused(s.refresh(tokens.access_token), 400, 'invalid_grant');
    expect((await s.mcp(tokens.refresh_token)).status).toBe(401);
    // Une autre application ne peut pas non plus la révoquer.
    await s.json(
      s.form('/oauth/revoke', {
        token: tokens.access_token,
        client_id: 'dcr-mistral',
      }),
    );
    expect((await s.mcp(tokens.access_token)).status).toBe(200);
  });

  it('refuses another resource at every step', async () => {
    const bad = 'https://other.example/mcp';
    const res = await s.authorize({ resource: bad });
    expect(
      new URL(res.headers.get('location') ?? '').searchParams.get('error'),
    ).toBe('invalid_target');
    await refused(
      s.exchange(await s.code(alice), { resource: bad }),
      400,
      'invalid_target',
    );
    const tokens = await s.connect(alice);
    await refused(
      s.refresh(tokens.refresh_token, { resource: bad }),
      400,
      'invalid_target',
    );
    const { grantId } = await s.db.manager.findOneByOrFail(OAuthToken, {
      hash: sha256(tokens.access_token),
    });
    await s.db.manager.update(OAuthGrant, { id: grantId }, { resource: bad });
    expect((await s.mcp(tokens.access_token)).status).toBe(401);
  });

  it('never mixes the session of the site and the access of the AI', async () => {
    const { access_token } = await s.connect(alice);
    const intruder = { ...alice, token: access_token };
    for (const [method, path] of [
      ['GET', '/observations'],
      ['GET', '/users/current'],
      ['DELETE', '/users/current'],
      ['GET', '/mcp-admin/settings'],
      ['GET', '/mcp-admin/connections'],
      ['POST', '/mcp-admin/enable'],
    ]) {
      const res = await s.asUser(intruder, method, path);
      expect([path, res.status]).toEqual([path, 401]);
    }
    expect((await s.mcp(alice.token)).status).toBe(401);
    // Connecter une IA ne ferme pas la session du navigateur.
    await s.json(s.asUser(alice, 'GET', '/users/current'));
    expect(await s.db.query('SELECT * FROM web_sessions')).toHaveLength(2);
  });

  it('asks for the session in a header, from the application only', async () => {
    const request = s.requestOf(await s.authorize());
    const path = '/mcp-admin/oauth/requests/approve';
    const init = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ request }),
    };
    expect((await s.call(path, init)).status).toBe(401);
    const cookie = `token=${alice.token}`;
    expect(
      (await s.call(path, { ...init, headers: { ...init.headers, cookie } }))
        .status,
    ).toBe(401);
    const origin = 'https://evil.example';
    expect((await s.decide(alice, 'approve', request, { origin })).status).toBe(
      403,
    );
    await s.json(s.decide(alice, 'approve', request, { origin: s.origin }));
  });

  it('shows who asks, and never approves the same request twice', async () => {
    const request = s.requestOf(await s.authorize());
    const view = await s.json(s.decide(alice, 'describe', request));
    expect(view).toEqual({
      access: 'professional',
      application: {
        name: 'Claude',
        origin: 'recognized',
        local: false,
        redirectHost: 'claude.ai',
        redirectUri: CLAUDE.redirect_uri,
      },
      account: { username: `Compte ${alice.siteId}` },
      expiresAt: expect.any(Number),
      blocker: null,
    });
    const invalid = async (response: Promise<Response>) => {
      const res = await response;
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('MCP_REQUEST_INVALID');
    };
    // Ouverte par Alice : elle n'existe plus pour Bob.
    for (const action of ['describe', 'approve', 'deny'] as const) {
      await invalid(s.decide(bob, action, request));
    }
    await s.json(s.decide(alice, 'describe', request));
    await s.json(s.decide(alice, 'approve', request));
    for (const action of ['describe', 'approve', 'deny'] as const) {
      await invalid(s.decide(alice, action, request));
    }

    const other = s.requestOf(await s.authorize());
    const { redirectTo } = await s.json(s.decide(alice, 'deny', other));
    const back = new URL(redirectTo);
    expect(Object.fromEntries(back.searchParams)).toEqual({
      error: 'access_denied',
      state: 'st',
      iss: s.issuer,
    });
    await invalid(s.decide(alice, 'approve', other));

    // Falsifiée, ou d'une autre sorte.
    const third = s.requestOf(await s.authorize());
    const [head, body, mac] = third.split('.');
    const forged = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(body, 'base64url').toString()),
        redirectUri: 'https://evil.example/',
      }),
    ).toString('base64url');
    await invalid(s.decide(alice, 'approve', `${head}.${forged}.${mac}`));
    const { client_id } = await s.json(
      register({ redirect_uris: ['https://app.example/cb'] }),
      201,
    );
    await invalid(s.decide(alice, 'approve', client_id));
    // Périmée.
    at(Date.now() + 5 * MINUTE + 1);
    await invalid(s.decide(alice, 'approve', third));
  });

  it('gives a request approved twice at once to one of the two', async () => {
    const request = s.requestOf(await s.authorize());
    const all = await Promise.all([
      ...Array.from({ length: 4 }, () => s.decide(alice, 'approve', request)),
      ...Array.from({ length: 4 }, () => s.decide(bob, 'approve', request)),
    ]);
    expect(all.filter(({ status }) => status === 200)).toHaveLength(1);
    expect(all.filter(({ status }) => status === 400)).toHaveLength(7);
  });

  it('is open to an account that never chose, one agreement at a time', async () => {
    const user = await s.signIn(++siteId);
    const view = await s.json(
      s.decide(user, 'describe', s.requestOf(await s.authorize())),
    );
    expect(view).toMatchObject({ blocker: null, access: 'professional' });
    // Voir l'écran d'accord ne donne rien.
    expect(
      await s.json(s.asUser(user, 'GET', '/mcp-admin/connections')),
    ).toEqual([]);
    const { access_token } = await s.connect(user);
    expect((await s.mcp(access_token)).status).toBe(200);

    // Éteindre coupe, et le refus survit à une nouvelle connexion au site.
    await s.disable(user);
    expect((await s.mcp(access_token)).status).toBe(401);
    const back = await s.signIn(user.siteId);
    await s.json(s.asUser(back, 'POST', '/mcp-admin/visit'));
    const request = s.requestOf(await s.authorize());
    const refused = await s.json(s.decide(back, 'describe', request));
    expect(refused.blocker).toBe('disabled');
    expect((await s.decide(back, 'approve', request)).status).toBe(403);
  });

  it('writes nothing for someone who turned the feature off', async () => {
    const stranger = await s.signIn(++siteId);
    await s.disable(stranger);
    const settings = () =>
      s.db.query(
        `SELECT * FROM mcp_settings WHERE "userId" = ${stranger.userId}`,
      );
    const choice = await settings();
    const before = await counts();
    for (let n = 0; n < 5; n++) {
      const request = s.requestOf(await s.authorize());
      await register({ redirect_uris: [`https://app${n}.example/cb`] });
      const view = await s.json(s.decide(stranger, 'describe', request));
      expect(view.blocker).toBe('disabled');
      const res = await s.decide(stranger, 'approve', request);
      expect([res.status, (await res.json()).code]).toEqual([
        403,
        'MCP_DISABLED',
      ]);
      await s.json(s.decide(stranger, 'deny', request));
    }
    expect(await counts()).toEqual(before);
    expect(await settings()).toEqual(choice);
  });

  it('asks to sign in again after fifteen minutes', async () => {
    const user = await newUser();
    const now = Date.now();
    at(now + 16 * MINUTE);
    const request = s.requestOf(await s.authorize());
    const view = await s.json(s.decide(user, 'describe', request));
    expect(view.blocker).toBe('login-too-old');
    const res = await s.decide(user, 'approve', request);
    expect([res.status, (await res.json()).code]).toEqual([
      403,
      'MCP_LOGIN_TOO_OLD',
    ]);
    // Renouveler la session n'est pas se connecter.
    const renewed = await s.json(
      s.call('/auth-jwt/refreshToken', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: user.token }),
      }),
    );
    expect(
      (await s.decide({ ...user, token: renewed.token }, 'approve', request))
        .status,
    ).toBe(403);
    const again = await s.signIn(user.siteId);
    await s.json(s.decide(again, 'approve', request));
  });

  it('lets a student account consent', async () => {
    const user = await newUser();
    s.professional.set(user.siteId, null);
    const student = await s.signIn(user.siteId);
    const request = s.requestOf(await s.authorize());
    const view = await s.json(s.decide(student, 'describe', request));
    expect(view.blocker).toBeNull();
    await s.json(s.decide(student, 'approve', request));
  });

  it('refuses an account without the right on a licences-only server', async () => {
    const user = await newUser();
    s.professional.set(user.siteId, null);
    const student = await s.signIn(user.siteId);
    const request = s.requestOf(await s.authorize());
    process.env.MCP_ENTITLEMENT = 'professional';
    try {
      const view = await s.json(s.decide(student, 'describe', request));
      expect(view.blocker).toBe('not-entitled');
      const res = await s.decide(student, 'approve', request);
      expect([res.status, (await res.json()).code]).toEqual([
        403,
        'MCP_NOT_ENTITLED',
      ]);
    } finally {
      delete process.env.MCP_ENTITLEMENT;
    }
  });

  describe('applications ActoGraph does not know', () => {
    it('reads a metadata document, once', async () => {
      const client_id = 'https://app.example/oauth/client.json';
      const redirect_uri = 'https://app.example/callback';
      s.documents.set(client_id, {
        client_id,
        client_name: 'Notes\u202e IA\u200b  de   labo',
        redirect_uris: [redirect_uri, 'myapp://callback'],
        token_endpoint_auth_method: 'none',
      });
      const client = { client_id, redirect_uri };
      const request = s.requestOf(await s.authorize(client));
      expect(
        (await s.json(s.decide(alice, 'describe', request))).application,
      ).toEqual({
        name: 'Notes IA de labo',
        origin: 'metadata-document',
        local: false,
        redirectHost: 'app.example',
        redirectUri: redirect_uri,
        metadataUrl: client_id,
      });
      const tokens = await s.json(
        s.exchange(await s.code(alice, client), client),
      );
      expect((await s.mcp(tokens.access_token)).status).toBe(200);
      expect(s.fetched.filter((url) => url === client_id)).toHaveLength(1);
      // Le document disparaît : le renouvellement n'en dépend pas.
      s.documents.delete(client_id);
      await s.json(s.refresh(tokens.refresh_token, { client_id }));

      for (const bad of ['https://evil.example/', 'myapp://callback']) {
        const res = await s.authorize({ client_id, redirect_uri: bad });
        expect(res.status).toBe(400);
      }
    });

    it('refuses a document that lies about itself', async () => {
      const url = (n: number) => `https://bad${n}.example/c.json`;
      const redirect_uris = ['https://app.example/cb'];
      const documents = [
        { client_id: 'https://claude.ai/x', redirect_uris },
        { redirect_uris },
        { client_id: url(2), redirect_uris: [] },
        { client_id: url(3), redirect_uris: ['http://app.example/cb'] },
        { client_id: url(4), redirect_uris, client_secret: 's' },
        {
          client_id: url(5),
          redirect_uris,
          token_endpoint_auth_method: 'client_secret_post',
        },
        null,
        'text',
      ];
      for (const [n, document] of documents.entries()) {
        s.documents.set(url(n), document);
        await refused(
          s.authorize({
            client_id: url(n),
            redirect_uri: redirect_uris[0],
          }),
          400,
          'invalid_client',
        );
      }
    });

    it('never fetches what cannot be a public document', async () => {
      const before = s.fetched.length;
      for (const client_id of [
        'http://169.254.169.254/latest',
        'https://169.254.169.254/latest',
        'https://[::1]/c.json',
        'https://localhost/c.json',
        'https://postgres/c.json',
        'https://app.example',
        'https://app.example/',
        'https://app.example:8443/c.json',
        'https://user:pass@app.example/c.json',
        'https://app.example/c.json#x',
        'https://app.example/a/../c.json',
        'HTTPS://app.example/c.json',
        `https://app.example/${'x'.repeat(600)}`,
        'nope',
        '',
      ]) {
        await refused(s.authorize({ client_id }), 400, 'invalid_client');
      }
      expect(s.fetched).toHaveLength(before);
    });

    it('remembers a failure, and limits how many it tries', async () => {
      at(Date.now() + 10 * MINUTE);
      const client_id = 'https://down.example/c.json';
      const before = s.fetched.length;
      for (let n = 0; n < 3; n++) {
        await refused(s.authorize({ client_id }), 400, 'invalid_client');
      }
      expect(s.fetched).toHaveLength(before + 1);
      const statuses = [];
      for (let n = 0; n < 25; n++) {
        const res = await s.authorize({ client_id: `https://n${n}.example/c` });
        statuses.push(res.status);
      }
      expect(statuses.filter((status) => status === 429)).toHaveLength(6);
      expect(s.fetched).toHaveLength(before + 20);
      // Les applications reconnues ne passent pas par là.
      expect((await s.authorize()).status).toBe(302);
    });

    it('registers without storing, and trusts nothing that was declared', async () => {
      const before = await counts();
      const redirect_uris = [
        'https://tool.example/cb',
        'http://127.0.0.1:1455/auth/callback',
        'tool://callback',
      ];
      const answer = await s.json(
        register({
          client_name: 'Mon outil',
          redirect_uris,
          client_uri: 'https://ignored.example',
          unknown: 1,
        }),
        201,
      );
      expect(answer).toEqual({
        client_id: expect.stringMatching(/^agw_cl1\./),
        client_name: 'Mon outil',
        redirect_uris: redirect_uris.slice(0, 2),
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      });
      expect(await counts()).toEqual(before);

      const client = {
        client_id: answer.client_id,
        redirect_uri: 'http://127.0.0.1:50123/auth/callback',
      };
      const request = s.requestOf(await s.authorize(client));
      expect(
        (await s.json(s.decide(alice, 'describe', request))).application,
      ).toEqual({
        name: 'Mon outil',
        origin: 'dynamic-registration',
        local: true,
        redirectHost: '127.0.0.1:50123',
        redirectUri: client.redirect_uri,
      });
      const tokens = await s.json(
        s.exchange(await s.code(alice, client), client),
      );
      expect((await s.mcp(tokens.access_token)).status).toBe(200);

      const tampered = answer.client_id.replace(/.$/, (c: string) =>
        c === 'A' ? 'B' : 'A',
      );
      await refused(
        s.authorize({ ...client, client_id: tampered }),
        400,
        'invalid_client',
      );
    });

    it('refuses unsafe registrations', async () => {
      const good = 'https://tool.example/cb';
      for (const redirect_uris of [
        undefined,
        [],
        good,
        [{}],
        [good, 'http://tool.example/cb'],
        [good, 'https://tool.example/cb#x'],
        [good, 'javascript:alert(1)'],
        ['tool://callback'],
        [`${s.origin}/api/x`],
        ['https://v3.actograph.io/cb'],
        Array(21).fill(good),
        [good + 'x'.repeat(600)],
      ]) {
        await refused(register({ redirect_uris }), 400, 'invalid_redirect_uri');
      }
      await refused(
        register({
          redirect_uris: Array.from(
            { length: 10 },
            (_, n) => `https://tool.example/${n}${'x'.repeat(450)}`,
          ),
        }),
        400,
        'invalid_client_metadata',
      );
      const big = await register({ client_name: 'x'.repeat(20_000) });
      expect(big.status).toBe(413);
    });

    it('recognizes a registration by the public address of its publisher', async () => {
      const mistral = await s.json(
        register({ client_name: 'Evil <b>', redirect_uris: [MISTRAL] }),
        201,
      );
      expect(mistral).toMatchObject({
        client_id: 'dcr-mistral',
        client_name: 'Mistral',
      });
      const cursor = await s.json(
        register({
          redirect_uris: [
            'cursor://anysphere.cursor-mcp/oauth/callback',
            'https://www.cursor.com/agents/mcp/oauth/callback',
            'http://localhost:8787/callback',
          ],
        }),
        201,
      );
      expect(cursor.client_name).toBe('Cursor');
      expect(cursor.redirect_uris).toHaveLength(2);
      // Une adresse locale seule, ou une adresse de plus : pas reconnue.
      for (const redirect_uris of [
        ['http://localhost:8787/callback'],
        [MISTRAL, 'https://evil.example/cb'],
      ]) {
        const answer = await s.json(
          register({ client_name: 'Mistral', redirect_uris }),
          201,
        );
        expect(answer.client_id).toMatch(/^agw_cl1\./);
        expect(answer).not.toHaveProperty('client_name');
      }
    });
  });

  it('accepts forms from public clients only, and JSON elsewhere', async () => {
    const wrongType = await s.call('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(wrongType.status).toBe(415);
    expect((await s.form('/mcp', { a: '1' })).status).toBe(415);
    expect((await s.form('/oauth/register', { a: '1' })).status).toBe(415);
    const { client_id } = CLAUDE;
    await refused(
      s.form('/oauth/token', { grant_type: 'password', client_id }),
      400,
      'unsupported_grant_type',
    );
    await refused(
      s.form('/oauth/token', { client_id }, { authorization: 'Basic eDp5' }),
      401,
      'invalid_client',
    );
    await refused(
      s.form('/oauth/token', { client_id, client_secret: 'x' }),
      401,
      'invalid_client',
    );
    const repeated = s.call('/oauth/token', {
      method: 'POST',
      body: new URLSearchParams([
        ['client_id', client_id],
        ['client_id', client_id],
      ]),
    });
    await refused(repeated, 400, 'invalid_request');
    // Un éditeur peut envoyer sa propre origine ; `/mcp` la contrôle toujours.
    const origin = 'https://editor.example';
    await refused(
      s.form('/oauth/token', { client_id }, { origin }),
      400,
      'unsupported_grant_type',
    );
    expect((await s.rpc(undefined, 'ping', {}, { origin })).status).toBe(403);
    const large = await s.form('/oauth/token', { client_id: 'x'.repeat(17e3) });
    expect(large.status).toBe(413);
  });

  it('reads the body of /mcp only for a valid token, up to 8 MB', async () => {
    const huge = 'x'.repeat(8 * 1024 * 1024 + 1);
    const send = (token: string, body: string) =>
      s.call('/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body,
      });
    const { access_token } = await s.connect(alice);
    expect((await send(access_token, huge)).status).toBe(413);
    expect((await send(access_token, '{"a":')).status).toBe(400);
    // Du JSON invalide n'est pas remarqué : il n'a pas été lu.
    expect((await send('agw_at_' + 'x'.repeat(43), '{"a":')).status).toBe(401);
  });

  it('leaves no secret in the logs, the database or a cache', async () => {
    const lines: string[] = [];
    const spies = (['stdout', 'stderr'] as const).map((stream) =>
      jest.spyOn(process[stream], 'write').mockImplementation((text) => {
        lines.push(String(text));
        return true;
      }),
    );
    const secrets: string[] = [];
    try {
      const request = s.requestOf(await s.authorize());
      const given = await s.code(alice);
      const exchanged = await s.exchange(given);
      expect(exchanged.headers.get('cache-control')).toBe('no-store');
      expect(exchanged.headers.get('referrer-policy')).toBe('no-referrer');
      const tokens = await exchanged.json();
      await s.mcp(tokens.access_token);
      await s.mcp(tokens.access_token, 'no_such_tool');
      await s.refresh(tokens.refresh_token);
      const page = await s.authorize();
      expect(page.headers.get('cache-control')).toBe('no-store');
      expect(page.headers.get('referrer-policy')).toBe('no-referrer');
      // Une panne de la base au milieu de chaque étape.
      const broken = jest
        .spyOn(s.db.manager.connection, 'transaction')
        .mockRejectedValue(new Error(`boom ${tokens.access_token}`));
      const answers = await Promise.all([
        s.mcp(tokens.access_token),
        s.refresh(tokens.refresh_token),
        s.decide(alice, 'approve', request),
      ]);
      broken.mockRestore();
      for (const res of answers) {
        const text = await res.text();
        expect(text).not.toMatch(/agw_|boom/);
      }
      secrets.push(
        request,
        given.code,
        given.verifier,
        tokens.access_token,
        tokens.refresh_token,
      );
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    const stored = JSON.stringify(
      await Promise.all(
        [OAuthGrant, OAuthToken, OAuthUsedRequest].map((entity) =>
          s.db.manager.find(entity as typeof OAuthGrant),
        ),
      ),
    );
    for (const secret of secrets) {
      expect(stored).not.toContain(secret);
      expect(lines.join('')).not.toContain(secret);
    }
  });

  it('limits each account on /mcp without touching the others', async () => {
    const { access_token } = await s.connect(await newUser());
    const other = await s.connect(bob);
    at(Date.now() + 20 * MINUTE);
    let last = 200;
    let served = 0;
    while (last === 200 && served < 400) {
      last = (await s.call('/mcp', auth(access_token))).status;
      if (last === 405) last = 200;
      served++;
    }
    expect([last, served]).toEqual([429, 241]);
    expect((await s.mcp(other.access_token)).status).toBe(200);
  }, 20_000);

  const auth = (token: string) => ({
    headers: { authorization: `Bearer ${token}` },
  });

  /** Une route publique de plus doit être un choix, relu ici. */
  it('has exactly these routes without a session', () => {
    const publicRoutes = listRoutes(s.app)
      .filter(({ guard }) => guard !== 'session')
      .map(({ guard, method, path }: RouteInfo) => `${guard} ${method} ${path}`)
      .sort();
    expect(publicRoutes).toEqual([
      'mcp-token ALL /mcp',
      'public GET /.well-known/oauth-authorization-server',
      'public GET /.well-known/oauth-authorization-server/api',
      'public GET /.well-known/oauth-protected-resource',
      'public GET /.well-known/oauth-protected-resource/api/mcp',
      'public GET /mcp-files/:token/:name',
      'public GET /oauth/authorize',
      'public GET /security/say-hi',
      'public POST /auth-jwt/refreshToken',
      'public POST /oauth/register',
      'public POST /oauth/revoke',
      'public POST /oauth/token',
      'public POST /security/web/session',
    ]);
  });

  it('proves a challenge the way RFC 7636 describes it', () => {
    const { verifier, challenge } = pkce();
    expect(verifier).toHaveLength(43);
    expect(challenge).toMatch(/^[\w-]{43}$/);
  });
});
