import { McpDesktopKey } from '../../db/entities/mcp-desktop-key.entity';
import {
  addLicense,
  chooseAccess,
  DesktopHarness,
  endpointFile,
  message,
  startDesktopHarness,
  stopDesktopHarness,
} from '../desktop-harness';
import { ChildProcess, spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpServerFactory } from '../../server/mcp-server';
import { Era, ERAS } from '../../test/mcp-harness';

const accept = { acceptedWarning: true } as const;
const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

/** Secret du fichier d'accès des faux serveurs. */
const SECRET = 'f'.repeat(64);
const writeEndpoint = (port: number) =>
  writeFileSync(endpointFile, JSON.stringify({ port, secret: SECRET }));
/** Preuve du vrai serveur, recalculée ici sans son code. */
const proofFor = (key: string, body: string, port: number, secret = SECRET) =>
  createHmac(
    'sha256',
    createHmac('sha256', secret)
      .update(`actograph-mcp-proof:${sha256(key)}`)
      .digest(),
  )
    .update(`${JSON.parse(body).nonce}:${port}`)
    .digest('hex');

const NOT_OPEN = 'ActoGraph is not open on this computer';
const CHANGED = 'notifications/tools/list_changed';
/** Ouvre la conversation comme un client de cette version du protocole. */
const HELLO = {
  '2025-11-25': {
    method: 'initialize',
    params: {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    },
  },
  '2026-07-28': { method: 'server/discover', params: {} },
};
const names = ({ result }: any) => result.tools.map(({ name }: any) => name);
/** Texte de l'erreur d'outil que lit l'IA. */
const failure = ({ result }: any): string => {
  expect(result.isError).toBe(true);
  return result.content[0].text;
};

const SCRIPT = join(__dirname, 'actograph-mcp-bridge.cjs');

/** Le pont, lancé et interrogé comme par un client d'IA. */
class Bridge {
  readonly child: ChildProcess;
  stdout = '';
  stderr = '';

  constructor(key: string | undefined, script = SCRIPT) {
    this.child = spawn(process.execPath, [script], {
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        ACTOGRAPH_MCP_ENDPOINT_FILE: endpointFile,
        ...(key && { ACTOGRAPH_MCP_KEY: key }),
      },
    });
    this.child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      this.stdout += chunk;
    });
    this.child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      this.stderr += chunk;
    });
  }

  write(text: string) {
    this.child.stdin?.write(text);
  }

  async ask(
    method: string,
    params: Record<string, unknown>,
    era: Era = '2026-07-28',
  ) {
    const request = message(method, params, era);
    this.write(JSON.stringify(request) + '\n');
    const deadline = Date.now() + 10_000;
    for (;;) {
      const reply = this.replies().find(({ id }) => id === request.id);
      if (reply) return reply;
      if (Date.now() > deadline) throw new Error('No reply: ' + this.stderr);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  /** Lève si stdout porte autre chose que des messages JSON-RPC complets. */
  replies(): any[] {
    const lines = this.stdout.split('\n').slice(0, -1);
    return lines.map((line) => {
      const reply = JSON.parse(line);
      expect(reply.jsonrpc).toBe('2.0');
      return reply;
    });
  }

  hello(era: Era) {
    return this.ask(HELLO[era].method, HELLO[era].params, era);
  }

  /** Attend que le pont annonce une nouvelle liste d'outils pour la n-ième fois. */
  async changed(count: number) {
    const deadline = Date.now() + 8000;
    const all = () => this.replies().filter(({ method }) => method === CHANGED);
    while (all().length < count && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(all()).toHaveLength(count);
    return all();
  }

  list(search?: string, era?: Era) {
    const args = search === undefined ? {} : { search };
    return this.ask(
      'tools/call',
      { name: 'list_chronicles', arguments: args },
      era,
    );
  }

  async stop() {
    const exited = new Promise((resolve) => this.child.once('exit', resolve));
    this.child.stdin?.end();
    return exited;
  }
}

/** Programme quelconque sur le port d'ActoGraph ; retient tout ce qu'il reçoit. */
async function fakeServer(
  answer: (path: string, body: string) => { status?: number; body: string },
) {
  let received = '';
  const server = http.createServer((req, res) => {
    received += `${req.method} ${req.url} ${req.rawHeaders.join(' ')}\n`;
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received += body + '\n';
      const reply = answer(String(req.url), body);
      res.writeHead(reply.status ?? 200, {
        'content-type': 'application/json',
      });
      res.end(reply.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  writeEndpoint(port);
  return {
    port,
    received: () => received,
    stop: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

describe('MCP desktop bridge', () => {
  let h: DesktopHarness;
  let key: string;
  const bridges: Bridge[] = [];
  const keys: string[] = [];
  const open = (value: string | undefined = key) => {
    const bridge = new Bridge(value);
    bridges.push(bridge);
    return bridge;
  };

  beforeAll(async () => {
    h = await startDesktopHarness();
    await addLicense(h);
    await chooseAccess('license');
    await h.addChronicle('alice', { name: 'Marche à pied' });
  });
  beforeEach(async () => {
    await h.settings.disable(h.users.alice);
    await h.settings.enable(h.users.alice, accept);
    ({ key } = await h.settings.createDesktopKey(h.users.alice));
    keys.push(key);
  });
  // Un pont resté ouvert solliciterait de lui-même le serveur de l'essai suivant.
  afterEach(() => {
    for (const { child } of bridges) child.kill();
  });
  afterAll(async () => {
    await stopDesktopHarness(h);
  });

  it.each(ERAS)('relays a whole conversation (%s)', async (era) => {
    const bridge = open();
    if (era === '2025-11-25') {
      const { result } = await bridge.hello(era);
      expect(result.protocolVersion).toBe(era);
      bridge.write(
        '{"jsonrpc":"2.0","method":"notifications/initialized"}\r\n',
      );
    } else {
      const { result } = await bridge.hello(era);
      expect(JSON.stringify(result)).toContain(era);
    }
    const { result } = await bridge.ask('tools/list', {}, era);
    expect(result.tools.map(({ name }: any) => name)).toContain(
      'list_chronicles',
    );
    const found = await bridge.list('marche à', era);
    expect(JSON.stringify(found.result)).toContain('Marche à pied');
    // Plusieurs appels de front, chacun avec sa réponse.
    const many = await Promise.all(
      Array.from({ length: 10 }, () => bridge.list(undefined, era)),
    );
    expect(new Set(many.map(({ id }) => id)).size).toBe(10);
    expect(many.every((reply) => reply.result && !reply.result.isError)).toBe(
      true,
    );
    // Aucune réponse à la notification : le compte est exact.
    const requests = 1 + 1 + 1 + 10;
    expect(bridge.replies()).toHaveLength(requests);
    expect(await bridge.stop()).toBe(0);
    expect(bridge.stderr).toBe('');
  });

  it('keeps a message whole when it holds a line separator', async () => {
    const bridge = open();
    const { result } = await bridge.list('a\u2028b\u2029c');
    expect(result.isError).not.toBe(true);
    expect(bridge.stderr).toBe('');
  });

  it('ignores what is not a message, and never answers a notification', async () => {
    const bridge = open();
    await h.door.stop();
    bridge.write('not json\n[]\n\n3\n');
    bridge.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    await bridge.list();
    expect(bridge.replies()).toHaveLength(1);
  });

  it('says that ActoGraph is closed, then follows it to its new port', async () => {
    const bridge = open();
    expect((await bridge.list()).result).toBeTruthy();
    const before = h.door.state.port as number;
    await h.door.stop();
    const missing = await bridge.list();
    expect(failure(missing)).toContain('or its AI access is switched off');
    // Arrêt brutal : le fichier reste et désigne un port fermé.
    writeFileSync(
      endpointFile,
      JSON.stringify({ port: before, secret: SECRET }),
    );
    expect(failure(await bridge.list())).toContain('or does not answer yet');
    for (const text of ['', '{', '{"port":"80"}', '{"port":80}', 'null']) {
      writeFileSync(endpointFile, text);
      expect(failure(await bridge.list())).toContain(NOT_OPEN);
    }
    rmSync(endpointFile);

    await h.door.sync();
    expect(h.door.state.port).not.toBe(before);
    expect((await bridge.list()).result).toBeTruthy();
  });

  it('says that the key is no longer valid', async () => {
    const bridge = open();
    const none = open('');
    await h.settings.createDesktopKey(h.users.alice);
    for (const reply of [await bridge.list(), await none.list()]) {
      expect(failure(reply)).toContain('The key of this assistant');
    }
    // Clé encore connue, mais refusée par la porte.
    await h.settings.createDesktopKey(h.users.alice).then((next) => {
      keys.push(next.key);
      key = next.key;
    });
    // La porte tient la clé en mémoire, mais relit son epoch à chaque appel.
    await h.db.manager.update(
      McpDesktopKey,
      { hash: sha256(key) },
      { epoch: 0 },
    );
    const refused = open();
    expect(failure(await refused.list())).toContain('create a new key');
    const { result } = await refused.ask('tools/list', {});
    expect(result.tools[0].description).toContain('no longer valid');
  });

  describe('with another program on the port', () => {
    const real = () => h.door.state.port as number;
    const post = async (port: number, body: string) =>
      (
        await fetch(`http://127.0.0.1:${port}/proof`, { method: 'POST', body })
      ).text();

    it.each<[string, (path: string, body: string) => any]>([
      ['a wrong proof', () => ({ body: `{"proof":"${'0'.repeat(64)}"}` })],
      ['no proof', () => ({ body: '{}' })],
      ['something else', () => ({ status: 404, body: '<html>' })],
      ['a huge answer', () => ({ body: 'x'.repeat(100_000) })],
    ])('never sends the key after %s', async (_, answer) => {
      const fake = await fakeServer(answer);
      try {
        // Toutes les façons de solliciter ActoGraph, minuterie comprise.
        const legacy = open();
        const modern = open();
        await legacy.hello('2025-11-25');
        await modern.hello('2026-07-28');
        for (const [bridge, era] of [
          [legacy, '2025-11-25'],
          [modern, '2026-07-28'],
        ] as const) {
          const reply = await bridge.list('contenu privé', era);
          expect(failure(reply)).toContain('The key of this assistant');
          await bridge.ask('ping', {}, era);
          expect(names(await bridge.ask('tools/list', {}, era))).toEqual([
            'actograph_status',
          ]);
          await bridge.ask('tools/call', { name: 'actograph_status' }, era);
          await bridge.ask('prompts/list', {}, era);
        }
        await new Promise((resolve) => setTimeout(resolve, 3300));
        expect(fake.received().split('/proof').length - 1).toBeGreaterThan(8);
        expect(fake.received()).not.toMatch(/agk_|authorization|\/mcp|privé/i);
        expect(fake.received()).not.toContain(sha256(key));
      } finally {
        await fake.stop();
      }
    });

    it('never sends the key to a relay of the real server', async () => {
      const genuine = real();
      const { secret } = JSON.parse(readFileSync(endpointFile, 'utf8'));
      let relayed = '';
      const server = http.createServer((req, res) => {
        let body = '';
        relayed += `${req.url} ${JSON.stringify(req.headers)}\n`;
        req.on('data', (chunk) => (body += chunk));
        req.on('end', async () => {
          const text = await post(genuine, body);
          relayed += text;
          res.end(text);
        });
      });
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const { port } = server.address() as AddressInfo;
      writeFileSync(endpointFile, JSON.stringify({ port, secret }));
      try {
        const reply = await open().list();
        expect(failure(reply)).toContain('The key of this assistant');
        // Une vraie preuve a bien été obtenue, mais pour l'autre port.
        expect(relayed).toMatch(/"proof":"[0-9a-f]{64}"/);
        expect(relayed).not.toMatch(/agk_|authorization|\/mcp/i);
      } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    });

    it('refuses a proof made from a copy of the database alone', async () => {
      // Tout ce que la base contient, sans le secret du fichier d'accès.
      const guess = 'e'.repeat(64);
      const fake = await fakeServer((_, body) => ({
        body: JSON.stringify({ proof: proofFor(key, body, fake.port, guess) }),
      }));
      try {
        const reply = await open().list();
        expect(failure(reply)).toContain('The key of this assistant');
        expect(fake.received()).not.toMatch(/agk_|authorization/i);
      } finally {
        await fake.stop();
      }
    });

    it('sends the key only on the connection that gave the proof', async () => {
      // Bonne preuve, puis connexion fermée : le suivant sur ce port n'a rien.
      const received: string[] = [];
      let connections = 0;
      const server = http.createServer((req, res) => {
        received.push(`${req.url} ${JSON.stringify(req.headers)}`);
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          const { port } = server.address() as AddressInfo;
          const proof = proofFor(key, body, port);
          res.writeHead(200, { connection: 'close' });
          res.end(JSON.stringify({ proof }));
        });
      });
      server.on('connection', () => connections++);
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const { port } = server.address() as AddressInfo;
      writeEndpoint(port);
      try {
        expect(failure(await open().list())).toContain(NOT_OPEN);
        expect(connections).toBe(1);
        expect(received).toHaveLength(1);
        expect(received[0]).not.toMatch(/agk_|authorization/i);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });

  it('says that the outcome is unknown when ActoGraph stops midway', async () => {
    const fake = await fakeServer((path, body) =>
      path === '/proof'
        ? { body: JSON.stringify({ proof: proofFor(key, body, fake.port) }) }
        : (void fake.stop(), { body: '' }),
    );
    const bridge = open();
    expect(failure(await bridge.list())).toContain(
      'may or may not have been done',
    );
    const { result } = await bridge.ask('tools/list', {});
    expect(result.tools[0].description).toContain(NOT_OPEN);
  });

  it.each(ERAS)(
    'answers a call that ActoGraph cuts by closing (%s)',
    async (era) => {
      const factory = h.module.get(McpServerFactory);
      const spy = jest
        .spyOn(factory, 'handle')
        .mockImplementation(() => new Promise(() => undefined));
      try {
        const bridge = open();
        const stuck = [bridge.list('a', era), bridge.list('b', era)];
        while (spy.mock.calls.length < 2) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        await h.door.stop();
        for (const reply of await Promise.all(stuck)) {
          expect(failure(reply)).toContain('may or may not have been done');
        }
      } finally {
        spy.mockRestore();
      }
    },
  );

  describe.each(ERAS)('started before ActoGraph (%s)', (era) => {
    const listen = (bridge: Bridge) =>
      bridge.write(
        JSON.stringify(
          message(
            'subscriptions/listen',
            { notifications: { toolsListChanged: true } },
            era,
          ),
        ) + '\n',
      );

    it('answers as the real server would', async () => {
      const shape = async (bridge: Bridge) => {
        const { result } = await bridge.hello(era);
        const { instructions, ...rest } = result;
        expect(instructions).toContain('ActoGraph');
        const listing = await bridge.ask('tools/list', {}, era);
        const list = { ...listing.result, tools: undefined };
        const { error } = await bridge.ask('prompts/list', {}, era);
        return { rest, list, error };
      };
      const online = await shape(open());
      await h.door.stop();
      expect(await shape(open())).toEqual(online);
    });

    it('tells an assistant set up before the standalone runtime what to change', async () => {
      // Sous Windows, ActoGraph pose son exécutable à part à côté du pont.
      const folder = mkdtempSync(join(tmpdir(), 'actograph-bridge-'));
      const script = join(folder, 'actograph-mcp-bridge.cjs');
      copyFileSync(SCRIPT, script);
      const instructions = async () => {
        const bridge = new Bridge(key, script);
        bridges.push(bridge);
        return (await bridge.hello(era)).result.instructions as string;
      };
      const NOTE = /replace only that value[^]*quit this assistant completely/;
      try {
        const plain = await instructions();
        expect(plain).not.toMatch(NOTE);
        writeFileSync(join(folder, 'actograph-mcp-node.exe'), '');
        // Lancé par un autre programme que cet exécutable : l'ancienne commande.
        const noted = await instructions();
        expect(noted.startsWith(plain)).toBe(true);
        expect(noted).toMatch(NOTE);
        await h.door.stop();
        expect(await instructions()).toMatch(NOTE);
      } finally {
        for (const { child } of bridges) child.kill();
        rmSync(folder, { recursive: true, force: true });
      }
    });

    it('offers one tool that says what to do, then follows ActoGraph', async () => {
      await h.door.stop();
      const bridge = open();
      await bridge.hello(era);
      if (era === '2026-07-28') listen(bridge);
      const closed = await bridge.ask('tools/list', {}, era);
      expect(names(closed)).toEqual(['actograph_status']);
      const [tool] = closed.result.tools;
      expect(tool.description).toContain(NOT_OPEN);
      expect(tool.annotations.readOnlyHint).toBe(true);
      const status = () =>
        bridge.ask(
          'tools/call',
          { name: 'actograph_status', arguments: {} },
          era,
        );
      const told = await status();
      expect(told.result.isError).toBeUndefined();
      expect(told.result.content[0].text).toContain(NOT_OPEN);
      expect(failure(await bridge.list('x', era))).toContain(NOT_OPEN);

      // Rien n'est demandé au pont : il voit seul ActoGraph s'ouvrir.
      await h.door.sync();
      const [opened] = await bridge.changed(1);
      if (era === '2026-07-28') {
        const ack = bridge
          .replies()
          .find(({ method }) => /acknowledged$/.test(method));
        expect(opened.params._meta).toEqual(ack.params._meta);
      } else {
        expect(opened).toEqual({ jsonrpc: '2.0', method: CHANGED });
      }
      expect(names(await bridge.ask('tools/list', {}, era))).toContain(
        'list_chronicles',
      );
      expect((await bridge.list('marche', era)).result.isError).not.toBe(true);
      expect((await status()).result.content[0].text).toContain('connected');

      // Et se fermer.
      await h.door.stop();
      await bridge.changed(2);
      expect(names(await bridge.ask('tools/list', {}, era))).toEqual([
        'actograph_status',
      ]);
      expect(await bridge.stop()).toBe(0);
      // Une ligne par changement, pas une par vérification.
      expect(bridge.stderr.trim().split('\n')).toHaveLength(3);
    });
  });

  it('negotiates the old protocol versions like the real server', async () => {
    const versions = ['2024-11-05', '2025-06-18', '2026-07-28', '2099-01-01'];
    const negotiate = async () => {
      const results: string[] = [];
      for (const protocolVersion of versions) {
        const params = { ...HELLO['2025-11-25'].params, protocolVersion };
        const reply = await open().ask('initialize', params, '2025-11-25');
        results.push(reply.result.protocolVersion);
      }
      return results;
    };
    const online = await negotiate();
    await h.door.stop();
    expect(await negotiate()).toEqual(online);
  });

  it('answers a client that asks for an unknown modern version', async () => {
    const unknown = async () => {
      const bridge = open();
      const request = message('server/discover', {}, '2026-07-28') as any;
      request.params._meta['io.modelcontextprotocol/protocolVersion'] =
        '2031-01-01';
      bridge.write(JSON.stringify(request) + '\n');
      while (!bridge.replies().length) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return bridge.replies()[0].error;
    };
    const online = await unknown();
    await h.door.stop();
    expect(await unknown()).toEqual(online);
  });

  // Doit rester le dernier essai : il relit tout ce que les ponts ont écrit.
  it('never prints the key', () => {
    expect(bridges.length).toBeGreaterThan(8);
    expect(bridges.some(({ stderr }) => stderr)).toBe(true);
    for (const { stdout, stderr } of bridges) {
      expect(stdout + stderr).not.toContain('agk_');
      for (const value of keys) {
        expect(stdout + stderr).not.toContain(value.slice(4));
        expect(stdout + stderr).not.toContain(sha256(value));
      }
    }
  });
});
