import { IsNull } from 'typeorm';
import { toUserId } from '../contracts/context';
import { McpFile } from '../db/entities/mcp-file.entity';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { sha256 } from '../web/seal';
import { Session, startWebDoor, WebDoorHarness } from '../web/web-harness';
import { DOWNLOADS_PER_MINUTE } from './file-limit.guard';
import { WebFileLinks } from './web-file-links.service';
import { FILE_LIMITS, WebFiles } from './web-files.service';

jest.setTimeout(60_000);

describe('files of the web door', () => {
  let s: WebDoorHarness;
  let files: WebFiles;
  let alice: Session;
  let bob: Session;
  let aliceToken: string;
  const limits = { ...FILE_LIMITS };
  /** Tout ce que l'API écrit pendant ces essais. */
  const logged: string[] = [];
  const writes = [process.stdout, process.stderr].map((stream) =>
    jest.spyOn(stream, 'write').mockImplementation((chunk) => {
      logged.push(String(chunk));
      return true;
    }),
  );
  const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
    (level) =>
      jest.spyOn(console, level).mockImplementation((...args) => {
        logged.push(args.map(String).join(' '));
      }),
  );
  /** Chaque adresse a son compteur : un essai n'épuise pas celui d'un autre. */
  let address = 0;
  beforeAll(async () => {
    s = await startWebDoor();
    files = s.module.get(WebFiles);
    alice = await s.signIn(7001);
    bob = await s.signIn(7002);
    await s.enable(alice);
    await s.enable(bob);
    aliceToken = (await s.connect(alice)).access_token;
    await s.connect(bob);
  });
  beforeEach(() => {
    address++;
  });
  afterEach(async () => {
    Object.assign(FILE_LIMITS, limits);
    await s.db.manager.clear(McpFile);
  });
  afterAll(async () => {
    await s?.stop();
    for (const mock of [...writes, ...consoles]) mock.mockRestore();
  });

  /** Connexion en cours, celle que la porte met dans le contexte. */
  const grantOf = ({ userId }: Session) =>
    s.db.manager.findOneOrFail(OAuthGrant, {
      where: { userId, revokedAt: IsNull() },
      order: { id: 'DESC' },
    });
  const contextOf = async (session: Session) => ({
    userId: toUserId(session.userId),
    grantId: (await grantOf(session)).id,
    door: 'web' as const,
    clientId: 'test',
    clientName: 'Test',
    epoch: (
      await s.db.manager.findOneByOrFail(McpSettings, {
        userId: session.userId,
      })
    ).epoch,
    access: 'professional' as const,
    canElicit: false,
  });
  const store = async (owner: Session, text = 'contenu', name = 'a.csv') =>
    files.store(await contextOf(owner), {
      name,
      mime: 'text/csv',
      content: Buffer.from(text),
    });
  const get = (token: string, init: RequestInit = {}, name = 'a.csv') =>
    s.call(`/mcp-files/${token}/${name}`, {
      ...init,
      headers: { 'x-forwarded-for': `198.51.100.${address}`, ...init.headers },
    });
  const headersOf = ({ headers }: Response) => {
    const all = Object.fromEntries(headers);
    // Propres à la connexion HTTP, pas à la réponse.
    for (const key of ['date', 'connection', 'keep-alive']) delete all[key];
    return all;
  };
  const refusal = async (response: Response) => ({
    status: response.status,
    headers: headersOf(response),
    body: await response.text(),
  });

  it('gives a link that downloads the file without signing in', async () => {
    const created = await s.json(
      s.mcp(aliceToken, 'create_chronicle', {
        name: 'Réunion ’élargie’ du 3 décembre',
        mode: 'calendar',
        timeZone: 'Europe/Paris',
        protocol: [
          {
            category: 'Posture',
            kind: 'state',
            observables: ['Debout', 'Assis'],
          },
        ],
        protocolBasis: { source: 'given_by_user' },
        readings: Array.from({ length: 1_200 }, (_, index) => ({
          time: new Date(Date.UTC(2026, 11, 3, 8) + index * 5_000)
            .toISOString()
            .slice(0, 19)
            .replace('T', ' '),
          observable: index % 2 ? 'Assis' : 'Debout',
        })),
      }),
    );
    const { id } = created.result.structuredContent;
    const answer = await s.json(
      s.mcp(aliceToken, 'export_chronicle', { id, format: 'jchronic' }),
    );
    const result = answer.result.structuredContent;
    expect(result).toMatchObject({
      delivery: 'link',
      mimeType: 'application/json',
      instruction: expect.stringContaining('"url"'),
    });
    expect(result).not.toHaveProperty('content');
    expect(result.expiresAt).toBeGreaterThan(Date.now() + 59 * 60_000);
    expect(result.instruction).toContain('needs no sign-in');
    expect(result.url.startsWith(`${s.api}/mcp-files/`)).toBe(true);
    // Le nom de l'adresse reste en lettres simples : elle survit à la copie.
    const [, token, name] =
      /\/mcp-files\/([A-Za-z0-9_-]{43})\/(Reunion_elargie_du_3_decembre_[\d-]+\.jchronic)$/.exec(
        result.url,
      ) ?? [];
    expect(name).toBeTruthy();

    const response = await fetch(result.url);
    expect(response.status).toBe(200);
    const headers = headersOf(response);
    expect(headers).toMatchObject({
      'content-type': 'application/json',
      'content-length': String(result.bytes),
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
      'content-security-policy': "sandbox; default-src 'none'",
      'cross-origin-resource-policy': 'same-origin',
    });
    expect(
      Object.keys(headers).filter((key) =>
        /cookie|^access-control|^etag$|^vary$/.test(key),
      ),
    ).toEqual([]);
    const disposition = headers['content-disposition'];
    expect(disposition).toMatch(/^attachment; /);
    expect(decodeURIComponent(disposition.split("UTF-8''")[1])).toBe(
      result.fileName,
    );
    expect(result.fileName).toMatch(/^Réunion ’élargie’ du 3 décembre_/);
    const text = await response.text();
    expect(Buffer.byteLength(text)).toBe(result.bytes);
    expect(JSON.parse(text).readings.length).toBeGreaterThan(1_199);

    // Plusieurs fois dans l'heure ; `HEAD` donne la même chose, sans contenu.
    const head = await fetch(result.url, { method: 'HEAD' });
    expect([head.status, await head.text()]).toEqual([200, '']);
    expect(headersOf(head)).toEqual(headers);
    expect((await fetch(result.url)).status).toBe(200);

    // Le secret n'est pas en base, seulement son empreinte.
    const rows = JSON.stringify(await s.db.manager.find(McpFile));
    expect(rows).not.toContain(token);
    expect(rows).toContain(sha256(token));
  });

  it('answers every dead link with the same 404', async () => {
    const { token } = await store(alice);
    const { token: expired } = await store(alice);
    const { token: erased } = await store(alice);
    await s.db.manager.update(
      McpFile,
      { id: sha256(expired) },
      { expiresAt: Date.now() - 1 },
    );
    await s.db.manager.delete(McpFile, { id: sha256(erased) });
    const [first, ...others] = await Promise.all(
      [
        expired,
        erased,
        'x'.repeat(43),
        token.slice(0, -1),
        `${token}A`,
        token.toLowerCase(),
        `${token}%20`,
        // L'empreinte lue dans une copie de la base n'ouvre rien.
        sha256(token),
        '1',
      ].map(async (bad) => refusal(await get(bad))),
    );
    expect(first.status).toBe(404);
    expect(first.body).toBe('{"message":"Not Found","statusCode":404}');
    expect(first.headers['cache-control']).toBe('no-store');
    for (const other of others) expect(other).toEqual(first);
    expect((await get(token)).status).toBe(200);
  });

  it('reads no session: signed in or not, only the link counts', async () => {
    const { token } = await store(alice);
    const plain = await refusal(await get(token));
    expect(plain.status).toBe(200);
    for (const headers of [
      { authorization: `Bearer ${bob.token}` },
      { cookie: `token=${bob.token}` },
      { authorization: 'Bearer nonsense', cookie: 'a=b' },
    ] as Record<string, string>[]) {
      expect(await refusal(await get(token, { headers }))).toEqual(plain);
      expect((await get('x'.repeat(43), { headers })).status).toBe(404);
    }
  });

  it('opens this exact address, and none around it', async () => {
    const { token } = await store(alice);
    for (const path of [
      '/mcp-files',
      `/mcp-files/${token}`,
      `/mcp-files/${token}/`,
      `/mcp-files/${token}/a/b`,
      `/mcp-admin/files/${sha256(token)}`,
    ]) {
      expect([path, (await s.call(path)).status]).toEqual([path, 404]);
    }
    expect((await s.call('/mcp-admin/connections')).status).toBe(401);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect([method, (await get(token, { method })).status]).toEqual([
        method,
        404,
      ]);
    }
    // Aucun autre site ne peut lire la réponse depuis une page.
    const foreign = await get(token, { headers: { origin: 'https://x.y' } });
    expect(foreign.status).toBe(403);
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull();
  });

  describe('stops with the access that made it', () => {
    let owner: Session;
    let token: string;
    let siteId = 7100;
    beforeEach(async () => {
      owner = await s.signIn(++siteId);
      await s.enable(owner);
      await s.connect(owner);
      ({ token } = await store(owner));
      expect((await get(token)).status).toBe(200);
    });
    afterEach(() => {
      delete process.env.MCP_WEB_CLIENTS;
      jest.spyOn(Date, 'now').mockRestore();
    });
    const isDead = async () => {
      const dead = await refusal(await get(token));
      expect(dead).toEqual(await refusal(await get('x'.repeat(43))));
      expect(dead.status).toBe(404);
    };
    const left = () => s.db.manager.countBy(McpFile, { userId: owner.userId });

    it('when the feature is turned off, even if turned on again', async () => {
      await s.disable(owner);
      await isDead();
      expect(await left()).toBe(0);
      await s.enable(owner);
      await isDead();
    });

    it('when the connection is cut, and only that one', async () => {
      await s.connect(owner);
      const { token: other } = await store(owner);
      const connections = await s.json(
        s.asUser(owner, 'GET', '/mcp-admin/connections'),
      );
      const { id } = connections[1];
      await s.asUser(owner, 'DELETE', `/mcp-admin/connections/${id}`);
      await isDead();
      expect((await get(other)).status).toBe(200);
      expect(await left()).toBe(1);
    });

    // Rien n'efface ici le fichier : c'est la lecture qui refuse.
    it.each<[string, () => Promise<unknown>]>([
      [
        'switched off in the settings',
        // Un choix de l'utilisateur a toujours un epoch : 0 voudrait dire
        // « jamais choisi », donc allumé sur le web.
        async () => {
          const { id } = await grantOf(owner);
          await s.db.manager.update(OAuthGrant, { id }, { epoch: 1 });
          await s.db.manager.update(
            McpSettings,
            { userId: owner.userId },
            { enabled: false, epoch: 1 },
          );
        },
      ],
      [
        'of another epoch',
        () =>
          s.db.manager.increment(
            McpSettings,
            { userId: owner.userId },
            'epoch',
            1,
          ),
      ],
      [
        'revoked',
        async () =>
          s.db.manager.update(
            OAuthGrant,
            { id: (await grantOf(owner)).id },
            { revokedAt: 1 },
          ),
      ],
      [
        'gone',
        async () =>
          s.db.manager.delete(OAuthGrant, { id: (await grantOf(owner)).id }),
      ],
      [
        'of another account',
        async () =>
          s.db.manager.update(
            McpFile,
            { userId: owner.userId },
            { grantId: (await grantOf(bob)).id },
          ),
      ],
      [
        'unknown',
        () =>
          s.db.manager.update(
            McpFile,
            { userId: owner.userId },
            { grantId: null },
          ),
      ],
      [
        'of a disabled account',
        () =>
          s.db.query(
            `UPDATE "user-jwt" SET activated = FALSE
             WHERE id = (SELECT "userJwtId" FROM users WHERE id = ${owner.userId})`,
          ),
      ],
    ])(
      'when the access is %s, though the file is still there',
      async (_, cut) => {
        await cut();
        expect(await left()).toBe(1);
        await isDead();
      },
    );

    it('when the account is erased', async () => {
      await s.json(s.asUser(owner, 'DELETE', '/users/current'), 204);
      await isDead();
      expect(await left()).toBe(0);
    });
  });

  it('limits downloads per address, and says when to come back', async () => {
    const { token } = await store(alice);
    // Une minute entière : le compteur repart à chaque minute.
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now());
    try {
      for (let n = 0; n < DOWNLOADS_PER_MINUTE; n++) {
        const { status } = await get(n % 2 ? token : 'x'.repeat(43));
        expect(status).toBe(n % 2 ? 200 : 404);
      }
      for (const link of [token, 'x'.repeat(43)]) {
        const refused = await get(link);
        expect(refused.status).toBe(429);
        const wait = Number(refused.headers.get('retry-after'));
        expect(wait).toBeGreaterThan(0);
        expect(wait).toBeLessThanOrEqual(60);
      }
      address++;
      expect((await get(token)).status).toBe(200);
    } finally {
      clock.mockRestore();
    }
  });

  it('serves one link to a few readers at a time', async () => {
    const { token } = await store(alice);
    const links = s.module.get(WebFileLinks);
    const release: (() => void)[] = [];
    const open = jest.spyOn(links, 'open').mockImplementation(async () => {
      await new Promise<void>((resolve) => release.push(resolve));
      return { name: 'a', mime: 'text/csv', content: Buffer.from('a') };
    });
    try {
      const running = [get(token), get(token), get(token)];
      while (release.length < 3) await new Promise((r) => setTimeout(r, 5));
      const refused = await get(token);
      expect(refused.status).toBe(429);
      expect(refused.headers.get('retry-after')).toBeTruthy();
      release.forEach((resolve) => resolve());
      for (const response of await Promise.all(running)) {
        expect(await response.text()).toBe('a');
      }
    } finally {
      open.mockRestore();
    }
    expect((await get(token)).status).toBe(200);
  });

  it('never writes the secret in its logs, even when it fails', async () => {
    const { token } = await store(alice);
    const links = s.module.get(WebFileLinks);
    const open = jest.spyOn(links, 'open').mockImplementation(async (given) => {
      throw new Error(`Cannot open ${given}`);
    });
    const before = logged.length;
    const failed = await get(token);
    open.mockRestore();
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain(token);
    // Adresse mal codée, refusée avant la route.
    expect((await get(`${token}%`)).status).toBe(400);
    await get(token);
    await get(token.slice(1));
    // L'échec est bien noté, sans le secret.
    expect(logged.slice(before).join('')).toContain('Request failed');
    expect(logged.join('')).not.toContain(token.slice(1));
    expect(logged.join('')).not.toContain('/mcp-files/');
  });

  it('serves an SVG as a download, never as a page', async () => {
    const { token } = await files.store(await contextOf(alice), {
      name: 'g.svg',
      mime: 'image/svg+xml',
      content: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    });
    const { headers } = await get(token, {}, 'g.svg');
    expect(headers.get('content-type')).toBe('image/svg+xml');
    expect(headers.get('content-disposition')).toMatch(/^attachment/);
    expect(headers.get('content-security-policy')).toContain('sandbox');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('forgets a file after one hour, and erases it', async () => {
    const { token, expiresAt } = await store(alice);
    const kept = sha256((await store(bob)).token);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 3_600_000);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(expiresAt - 1);
    expect((await get(token)).status).toBe(200);
    clock.mockReturnValue(expiresAt);
    expect((await get(token)).status).toBe(404);
    clock.mockRestore();
    await s.db.manager.update(
      McpFile,
      { id: sha256(token) },
      { expiresAt: Date.now() - 1 },
    );
    // Le passage horaire efface pour tous les comptes.
    await files.purge();
    expect(await s.db.manager.find(McpFile, { select: ['id'] })).toEqual([
      { id: kept },
    ]);
    // Une remise efface aussi les périmés au passage.
    await s.db.manager.update(McpFile, { id: kept }, { expiresAt: 1 });
    await store(alice);
    expect(await s.db.manager.countBy(McpFile, { id: kept })).toBe(0);
  });

  it('limits the number and the size of files, per account', async () => {
    FILE_LIMITS.maxFiles = 3;
    const sent = await Promise.allSettled(
      Array.from({ length: 6 }, () => store(alice)),
    );
    expect(sent.filter(({ status }) => status === 'fulfilled')).toHaveLength(3);
    await expect(store(alice)).rejects.toMatchObject({
      code: 'FILE_LIMIT_REACHED',
      message: expect.stringContaining('60 minutes'),
    });
    await store(bob);
    // Un fichier périmé rend sa place.
    const [first] = await s.db.manager.findBy(McpFile, {
      userId: alice.userId,
    });
    await s.db.manager.update(McpFile, { id: first.id }, { expiresAt: 1 });
    await store(alice);

    FILE_LIMITS.maxFiles = 20;
    FILE_LIMITS.maxBytes = 30;
    await expect(store(alice, 'x'.repeat(20))).rejects.toMatchObject({
      code: 'FILE_LIMIT_REACHED',
    });
    await expect(store(alice, 'x'.repeat(31))).rejects.toMatchObject({
      message: expect.stringContaining('too large'),
    });
  });

  it('stores nothing once the user has turned the access off', async () => {
    const ctx = { ...(await contextOf(alice)), epoch: 999 };
    await expect(
      files.store(ctx, {
        name: 'a',
        mime: 'text/csv',
        content: Buffer.from(''),
      }),
    ).rejects.toMatchObject({ code: 'MCP_DISABLED' });
  });

  it('makes no link without a connection to cut it with', async () => {
    await expect(
      files.store(
        { ...(await contextOf(alice)), grantId: undefined } as never,
        { name: 'a', mime: 'text/csv', content: Buffer.from('') },
      ),
    ).rejects.toThrow('needs a web connection');
  });

  it('erases the content with the account', async () => {
    await store(alice, 'SECRET-ALICE');
    await store(bob);
    // Dernier essai : le compte de Bob disparaît, sans ses autres données.
    await s.db.query(`DELETE FROM mcp_files WHERE "userId" = ${alice.userId}`);
    const user = await s.db.query(
      `INSERT INTO users (firstname) VALUES ('Carol') RETURNING id`,
    );
    const userId = Number(user[0].id);
    await s.db.manager.insert(McpFile, {
      id: 'c'.repeat(32),
      userId,
      name: 'x',
      mime: 'text/csv',
      bytes: 'U0VDUkVU',
      size: 6,
      expiresAt: Date.now() + 60_000,
    });
    await s.db.query(`DELETE FROM users WHERE id = ${userId}`);
    expect(await s.db.manager.countBy(McpFile, { userId })).toBe(0);
    expect(await s.db.manager.countBy(McpFile, { userId: bob.userId })).toBe(1);
  });
});
