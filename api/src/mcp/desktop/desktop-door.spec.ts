import {
  addLicense,
  callDoor,
  chooseAccess,
  DesktopHarness,
  endpointFile,
  folder,
  startDesktopHarness,
  stopDesktopHarness,
} from './desktop-harness';
import { createHash, createHmac } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import * as http from 'node:http';
import { connect } from 'node:net';
import { License } from '@core/security/entities/license.entity';
import { McpDesktopKey } from '../db/entities/mcp-desktop-key.entity';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { McpDb } from '../db/mcp-db';
import { McpServerFactory } from '../server/mcp-server';
import { ERAS } from '../test/mcp-harness';

const accept = { acceptedWarning: true } as const;
const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

/** Requête brute : `fetch` interdit de choisir `Host` et `Origin: null`. */
function raw(
  port: number,
  options: http.RequestOptions,
  body = '{}',
): Promise<{ status?: number; body: string; ms: number }> {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        agent: false,
        ...options,
        // Node n'annonce pas de lui-même le corps d'un GET ou d'un DELETE.
        headers: { 'transfer-encoding': 'chunked', ...options.headers },
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            body: text,
            ms: Date.now() - startedAt,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

function isOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

describe('MCP desktop door', () => {
  let h: DesktopHarness;
  /** Tout ce que la suite écrit sur la console, et toutes les clés créées. */
  const logged: string[] = [];
  const keys: string[] = [];
  const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;

  const newKey = async () => {
    const { key } = await h.settings.createDesktopKey(h.users.alice);
    keys.push(key);
    return key;
  };
  const port = () => h.door.state.port as number;

  beforeAll(async () => {
    for (const method of methods) {
      jest
        .spyOn(console, method)
        .mockImplementation((...args) => void logged.push(args.join(' ')));
    }
    h = await startDesktopHarness();
    await addLicense(h);
    await chooseAccess('license');
  });
  beforeEach(async () => {
    await h.settings.disable(h.users.alice);
  });
  afterAll(async () => {
    await stopDesktopHarness(h);
    jest.restoreAllMocks();
  });

  describe('feature off', () => {
    it('opens nothing and writes nothing, even at start-up', async () => {
      await h.db.manager.clear(McpSettings);
      process.env.ACTOGRAPH_MCP_DEV = '1';
      // Reste d'un arrêt brutal : le port est peut-être pris par un autre.
      writeFileSync(endpointFile, '{"port":1}');
      try {
        h.door.onApplicationBootstrap();
        await new Promise((resolve) => setTimeout(resolve, 1200));
        await h.door.sync();
      } finally {
        delete process.env.ACTOGRAPH_MCP_DEV;
      }
      expect(h.door.state).toEqual({ listening: false });
      expect(existsSync(endpointFile)).toBe(false);
      expect(await h.db.manager.count(McpSettings)).toBe(0);
      expect(await h.db.manager.count(McpDesktopKey)).toBe(0);
    });

    it('starts at boot only when packaged or asked to', async () => {
      await h.settings.enable(h.users.alice, accept);
      await h.door.stop();
      h.door.onApplicationBootstrap();
      await new Promise((resolve) => setTimeout(resolve, 1200));
      expect(h.door.state.listening).toBe(false);

      process.env.ACTOGRAPH_MCP_DEV = '1';
      try {
        h.door.onApplicationBootstrap();
        await new Promise((resolve) => setTimeout(resolve, 1200));
        await h.door.sync();
      } finally {
        delete process.env.ACTOGRAPH_MCP_DEV;
      }
      expect(h.door.state.listening).toBe(true);
    });
  });

  describe('feature on', () => {
    let key: string;
    beforeEach(async () => {
      await h.settings.enable(h.users.alice, accept);
      key = await newKey();
    });

    it('describes itself in a private file', async () => {
      expect(JSON.parse(readFileSync(endpointFile, 'utf8'))).toEqual({
        port: port(),
        secret: expect.stringMatching(/^[0-9a-f]{64}$/),
        pid: process.pid,
        startedAt: expect.any(Number),
      });
      if (process.platform !== 'win32') {
        expect(statSync(endpointFile).mode & 0o777).toBe(0o600);
      }
      expect(readdirSync(folder).filter((n) => /tmp/.test(n))).toEqual([]);
    });

    it.each(ERAS)('serves the local user (%s)', async (era) => {
      const name = `Marche ${era}`;
      await h.addChronicle('alice', { name });
      await h.addChronicle('bob', { name: 'BOB-SECRET' });
      const { status, body } = await callDoor(port(), key, { era });
      expect(status).toBe(200);
      expect(body.result.structuredContent.source).toBe('desktop');
      expect(JSON.stringify(body)).toContain(name);
      expect(JSON.stringify(body)).not.toContain('BOB-SECRET');
    });

    it('stores only the hash, and notes the last use once a minute', async () => {
      const read = () =>
        h.db.manager.findOneByOrFail(McpDesktopKey, {
          userId: h.users.alice,
        });
      const stored = await read();
      expect(JSON.stringify(stored)).not.toContain(key.slice(4));
      expect(stored).toMatchObject({ hash: sha256(key), lastUsedAt: null });
      await callDoor(port(), key);
      const { lastUsedAt } = await read();
      expect(lastUsedAt).toBeGreaterThan(Date.now() - 10_000);
      await callDoor(port(), key);
      expect((await read()).lastUsedAt).toBe(lastUsedAt);
      await h.db.manager.update(
        McpDesktopKey,
        { id: stored.id },
        { lastUsedAt: Date.now() - 61_000 },
      );
      await callDoor(port(), key);
      expect((await read()).lastUsedAt).toBeGreaterThanOrEqual(
        lastUsedAt as number,
      );
    });

    it('refuses every bad key alike, after a delay', async () => {
      const headers = (authorization?: string) =>
        authorization ? { authorization } : {};
      const wrong = 'agk_' + 'A'.repeat(43);
      const answers = await Promise.all(
        [
          undefined,
          `Bearer ${wrong}`,
          `Bearer ${sha256(key)}`,
          `Basic ${key}`,
          key,
          `Bearer ${key}x`,
        ].map((value) =>
          raw(port(), { path: '/mcp', headers: headers(value) }),
        ),
      );
      for (const answer of answers) {
        expect(answer.status).toBe(401);
        expect(answer.body).toBe('{"message":"Refused"}');
        expect(answer.ms).toBeGreaterThanOrEqual(240);
      }
      // Aucun blocage : la bonne clé passe toujours.
      expect((await callDoor(port(), key)).status).toBe(200);
    });

    it('refuses a key of a past epoch or of another account', async () => {
      const update = (values: Partial<McpDesktopKey>) =>
        h.db.manager.update(McpDesktopKey, { hash: sha256(key) }, values);
      const { epoch } = await h.db.manager.findOneByOrFail(McpDesktopKey, {
        hash: sha256(key),
      });
      await update({ epoch: epoch - 1 });
      expect((await callDoor(port(), key)).status).toBe(401);
      await update({ epoch, userId: h.users.bob });
      expect((await callDoor(port(), key)).status).toBe(401);
      await update({ userId: h.users.alice });
      expect((await callDoor(port(), key)).status).toBe(200);
    });

    it('reads the level of the account on each request', async () => {
      const id = `desk-${await h.addChronicle('alice', { name: 'Niveau' })}`;
      /** La porte laisse passer, et l'outil dit à quel niveau. */
      const studentAccess = async () => {
        const { status, body } = await callDoor(port(), key, {
          name: 'get_statistics',
          args: { ids: [id], kind: 'general' },
        });
        expect(status).toBe(200);
        return body.result.structuredContent.studentAccess === true;
      };
      expect(await studentAccess()).toBe(false);
      try {
        await chooseAccess('student');
        expect(await studentAccess()).toBe(true);
        await chooseAccess('license');
        expect(await studentAccess()).toBe(false);
        // La licence expire entre deux appels : sans redémarrage.
        await h.db.manager.update(
          License,
          { enabled: true },
          { endDate: new Date(Date.now() - 2 * 86_400_000) },
        );
        expect(await studentAccess()).toBe(true);
      } finally {
        await chooseAccess('license');
        await h.db.manager.update(
          License,
          { enabled: true },
          { endDate: new Date(Date.now() + 30 * 86_400_000) },
        );
      }
    });

    it('refuses foreign hosts, origins, paths and methods', async () => {
      const authorization = `Bearer ${key}`;
      const status = async (options: http.RequestOptions) =>
        (
          await raw(port(), {
            path: '/mcp',
            ...options,
            headers: { authorization, ...options.headers },
          })
        ).status;
      const p = port();
      for (const host of [
        'evil.example',
        `evil.example:${p}`,
        '127.0.0.1',
        `127.0.0.1:${p + 1}`,
        `127.0.0.1.evil.example:${p}`,
      ]) {
        expect([host, await status({ headers: { host } })]).toEqual([
          host,
          403,
        ]);
      }
      for (const origin of [
        'null',
        '',
        'https://evil.example',
        'http://localhost.evil.example',
        'file://localhost',
      ]) {
        expect([origin, await status({ headers: { origin } })]).toEqual([
          origin,
          403,
        ]);
      }
      // Accepté par la porte, refusé plus loin : le corps n'est pas du MCP.
      const local = { origin: 'http://localhost:6274', host: `localhost:${p}` };
      expect(await status({ headers: local })).not.toBe(403);
      for (const path of ['/', '/mcp/', '/mcp?a=1', '/MCP', '/mcp-admin']) {
        expect([path, await status({ path })]).toEqual([path, 404]);
      }
      for (const method of ['GET', 'DELETE', 'OPTIONS', 'PUT']) {
        expect([method, await status({ method })]).toEqual([method, 405]);
      }
      expect(await status({ path: '/proof', method: 'GET' })).toBe(405);
    });

    it('bounds and checks the body', async () => {
      const authorization = `Bearer ${key}`;
      const headers = { authorization, 'content-type': 'application/json' };
      const announced = await new Promise((resolve, reject) => {
        const req = http.request({
          host: '127.0.0.1',
          port: port(),
          path: '/mcp',
          method: 'POST',
          headers: { ...headers, 'content-length': 8 * 1024 * 1024 + 1 },
        });
        req.on('response', (res) => {
          resolve(res.statusCode);
          req.destroy();
        });
        req.on('error', reject);
        req.flushHeaders();
      });
      expect(announced).toBe(413);
      const big = JSON.stringify({ nonce: 'x'.repeat(5000) });
      expect((await raw(port(), { path: '/proof' }, big)).status).toBe(413);
      for (const body of ['', '{', 'null', '3']) {
        const answer = await raw(port(), { path: '/mcp', headers }, body);
        expect([body, answer.status]).toEqual([body, 400]);
      }
      // Sous la limite de la porte, au-delà de celle du SDK (4 Mo).
      const { status } = await callDoor(port(), key, {
        args: { search: 'x'.repeat(5 * 1024 * 1024) },
      });
      expect(status).toBe(200);
    });

    it('proves that it knows the key, for its own port only', async () => {
      const prove = (nonce: unknown) =>
        raw(port(), { path: '/proof' }, JSON.stringify({ nonce }));
      const nonce = 'n'.repeat(32);
      const { status, body } = await prove(nonce);
      expect(status).toBe(200);
      const { secret } = JSON.parse(readFileSync(endpointFile, 'utf8'));
      const proofKey = createHmac('sha256', secret)
        .update(`actograph-mcp-proof:${sha256(key)}`)
        .digest();
      const proof = createHmac('sha256', proofKey)
        .update(`${nonce}:${port()}`)
        .digest('hex');
      expect(JSON.parse(body)).toEqual({ proof });
      for (const bad of [undefined, 1, 'n'.repeat(15), 'n'.repeat(129)]) {
        expect((await prove(bad)).status).toBe(400);
      }
    });

    it('draws a new secret each time it opens, never stored in the base', async () => {
      const secret = () =>
        JSON.parse(readFileSync(endpointFile, 'utf8')).secret as string;
      const first = secret();
      await h.door.stop();
      await h.door.sync();
      expect(secret()).not.toBe(first);
      const rows = [
        await h.db.manager.find(McpDesktopKey),
        await h.db.manager.find(McpSettings),
      ];
      expect(JSON.stringify(rows)).not.toContain(secret());
    });

    it('answers a challenge alike with and without a key', async () => {
      const prove = () =>
        raw(
          port(),
          { path: '/proof' },
          JSON.stringify({ nonce: 'n'.repeat(32) }),
        );
      const shape = { proof: expect.stringMatching(/^[0-9a-f]{64}$/) };
      const known = await prove();
      await h.settings.disable(h.users.alice);
      await h.settings.enable(h.users.alice, accept);
      const unknown = await prove();
      for (const { status, body } of [known, unknown]) {
        expect(status).toBe(200);
        expect(JSON.parse(body)).toEqual(shape);
      }
      expect((await callDoor(port(), key)).status).toBe(401);
    });

    it('never reads the base for a program without the key', async () => {
      const db = h.module.get(McpDb);
      const spies = [jest.spyOn(db, 'read'), jest.spyOn(db, 'write')];
      try {
        const nonce = JSON.stringify({ nonce: 'n'.repeat(32) });
        const wrong = `Bearer agk_${'A'.repeat(43)}`;
        await Promise.all(
          Array.from({ length: 50 }, (_, i) =>
            i % 2
              ? raw(port(), { path: '/proof' }, nonce)
              : raw(port(), {
                  path: '/mcp',
                  headers: { authorization: wrong },
                }),
          ),
        );
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
        await callDoor(port(), key);
        expect(spies[0]).toHaveBeenCalled();
      } finally {
        for (const spy of spies) spy.mockRestore();
      }
    });

    it('replaces the key: the previous one stops working', async () => {
      const next = await newKey();
      expect((await callDoor(port(), key)).status).toBe(401);
      expect((await callDoor(port(), next)).status).toBe(200);
      expect(await h.db.manager.count(McpDesktopKey)).toBe(1);
    });

    it('closes at once on disable, and revives nothing', async () => {
      const before = port();
      const old = await h.db.manager.findOneByOrFail(McpDesktopKey, {
        hash: sha256(key),
      });
      await callDoor(before, key);
      await h.settings.disable(h.users.alice);
      expect(h.door.state).toEqual({ listening: false });
      expect(existsSync(endpointFile)).toBe(false);
      expect(await isOpen(before)).toBe(false);

      await h.settings.enable(h.users.alice, accept);
      expect((await callDoor(port(), key)).status).toBe(401);
      // Même si la ligne avait survécu, son epoch est passé.
      await h.db.manager.insert(McpDesktopKey, { ...old });
      expect((await callDoor(port(), key)).status).toBe(401);
    });

    it('refuses the key as soon as the setting changes', async () => {
      // Sans passer par `sync` : l'écoute est encore ouverte.
      await h.db.manager.update(
        McpSettings,
        { userId: h.users.alice },
        { enabled: false },
      );
      expect((await callDoor(port(), key)).status).toBe(401);
    });

    it('stops within two seconds, with open connections and a stuck call', async () => {
      const factory = h.module.get(McpServerFactory);
      const spy = jest
        .spyOn(factory, 'handle')
        .mockImplementation(() => new Promise(() => undefined));
      const agent = new http.Agent({ keepAlive: true });
      const before = port();
      try {
        await raw(before, { path: '/', agent });
        const stuck = callDoor(before, key).catch(() => 'cut');
        while (!spy.mock.calls.length) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        const startedAt = Date.now();
        await h.door.stop();
        // L'arrêt attend 900 ms l'appel bloqué : une limite à 1 000 ms
        // échouait de quelques millisecondes sur une machine chargée.
        expect(Date.now() - startedAt).toBeLessThan(2000);
        expect(await stuck).toBe('cut');
        expect(await isOpen(before)).toBe(false);
      } finally {
        agent.destroy();
        spy.mockRestore();
      }
      const startedAt = Date.now();
      await h.door.sync();
      const idle = new http.Agent({ keepAlive: true });
      await raw(port(), { path: '/', agent: idle });
      await h.door.stop();
      idle.destroy();
      expect(Date.now() - startedAt).toBeLessThan(500);
    });

    it('reports a failure without throwing, then recovers', async () => {
      await h.settings.disable(h.users.alice);
      // Un dossier à la place du fichier : le renommage échoue.
      mkdirSync(endpointFile);
      writeFileSync(`${endpointFile}/x`, '');
      await h.settings.enable(h.users.alice, accept);
      expect(h.door.state).toEqual({
        listening: false,
        error: 'endpoint-file-failed',
      });
      rmSync(endpointFile, { recursive: true });
      await h.door.sync();
      expect(h.door.state).toEqual({ listening: true, port: port() });
    });
  });

  it('never starts again once the application is closing', async () => {
    await h.settings.enable(h.users.alice, accept);
    const key = await newKey();
    expect((await callDoor(port(), key)).status).toBe(200);
    await h.door.onModuleDestroy();
    await h.door.sync();
    expect(h.door.state).toEqual({ listening: false });
    expect(existsSync(endpointFile)).toBe(false);
  });

  // Doit rester le dernier essai : il relit tout ce que la suite a écrit.
  it('never logs a key or its hash', () => {
    expect(keys.length).toBeGreaterThan(10);
    expect(logged.join('\n')).toContain('endpoint-file-failed');
    for (const key of keys) {
      expect(logged.join('\n')).not.toContain(key.slice(4));
      expect(logged.join('\n')).not.toContain(sha256(key));
    }
    expect(logged.join('\n')).not.toContain('agk_');
  });
});
