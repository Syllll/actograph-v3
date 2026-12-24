import {
  chooseAccess,
  DesktopHarness,
  endpointFile,
  message,
  startDesktopHarness,
  stopDesktopHarness,
} from '../desktop-harness';
import { ChildProcess, spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Era, ERAS } from '../../test/mcp-harness';

const accept = { acceptedWarning: true } as const;
const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

/** Le pont, lancé et interrogé comme par un client d'IA. */
class Bridge {
  readonly child: ChildProcess;
  stdout = '';
  stderr = '';

  constructor(key: string | undefined) {
    this.child = spawn(
      process.execPath,
      [join(__dirname, 'actograph-mcp-bridge.cjs')],
      {
        env: {
          ELECTRON_RUN_AS_NODE: '1',
          ACTOGRAPH_MCP_ENDPOINT_FILE: endpointFile,
          ...(key && { ACTOGRAPH_MCP_KEY: key }),
        },
      },
    );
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
  writeFileSync(endpointFile, JSON.stringify({ port }));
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
    process.env.MCP_ENTITLEMENT = 'all';
    await h.addChronicle('alice', { name: 'Marche à pied' });
  });
  beforeEach(async () => {
    await h.settings.disable(h.users.alice);
    await h.settings.enable(h.users.alice, accept);
    ({ key } = await h.settings.createDesktopKey(h.users.alice));
    keys.push(key);
  });
  afterAll(async () => {
    for (const { child } of bridges) child.kill();
    await stopDesktopHarness(h);
  });

  it.each(ERAS)('relays a whole conversation (%s)', async (era) => {
    const bridge = open();
    if (era === '2025-11-25') {
      const { result } = await bridge.ask(
        'initialize',
        {
          protocolVersion: era,
          capabilities: {},
          clientInfo: { name: 'test', version: '1' },
        },
        era,
      );
      expect(result.protocolVersion).toBe(era);
      bridge.write(
        '{"jsonrpc":"2.0","method":"notifications/initialized"}\r\n',
      );
    } else {
      const { result } = await bridge.ask('server/discover', {}, era);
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
    expect(missing.error).toEqual({
      code: -32000,
      message: expect.stringContaining('ActoGraph is not running'),
    });
    // Arrêt brutal : le fichier reste et désigne un port fermé.
    writeFileSync(endpointFile, JSON.stringify({ port: before }));
    expect((await bridge.list()).error.message).toBe(
      'ActoGraph is not running on this computer. Ask the user to open ActoGraph, then try again.',
    );
    for (const text of ['', '{', '{"port":"80"}', '{"port":0}', 'null']) {
      writeFileSync(endpointFile, text);
      expect((await bridge.list()).error.message).toContain('not running');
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
      expect(reply.error.message).toContain('the key is no longer valid');
    }
    // Clé encore connue, mais refusée par la porte.
    await h.settings.createDesktopKey(h.users.alice).then((next) => {
      keys.push(next.key);
      key = next.key;
    });
    delete process.env.MCP_ENTITLEMENT;
    try {
      await chooseAccess('student');
      expect((await open().list()).error.message).toContain(
        'the key is no longer valid',
      );
    } finally {
      process.env.MCP_ENTITLEMENT = 'all';
    }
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
        const { error } = await open().list('contenu privé');
        expect(error.message).toContain('refused this connection');
        expect(fake.received()).toContain('/proof');
        expect(fake.received()).not.toMatch(/agk_|authorization|\/mcp|privé/i);
        expect(fake.received()).not.toContain(sha256(key));
      } finally {
        await fake.stop();
      }
    });

    it('never sends the key to a relay of the real server', async () => {
      const genuine = real();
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
      writeFileSync(endpointFile, JSON.stringify({ port }));
      try {
        const { error } = await open().list();
        expect(error.message).toContain('refused this connection');
        // Une vraie preuve a bien été obtenue, mais pour l'autre port.
        expect(relayed).toMatch(/"proof":"[0-9a-f]{64}"/);
        expect(relayed).not.toMatch(/agk_|authorization|\/mcp/i);
      } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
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
          const { nonce } = JSON.parse(body);
          const { port } = server.address() as AddressInfo;
          const proof = createHmac('sha256', sha256(key))
            .update(`${nonce}:${port}`)
            .digest('hex');
          res.writeHead(200, { connection: 'close' });
          res.end(JSON.stringify({ proof }));
        });
      });
      server.on('connection', () => connections++);
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const { port } = server.address() as AddressInfo;
      writeFileSync(endpointFile, JSON.stringify({ port }));
      try {
        const { error } = await open().list();
        expect(error.message).toContain('ActoGraph is not running');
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
        ? {
            body: JSON.stringify({
              proof: createHmac('sha256', sha256(key))
                .update(`${JSON.parse(body).nonce}:${fake.port}`)
                .digest('hex'),
            }),
          }
        : (void fake.stop(), { body: '' }),
    );
    const { error } = await open().list();
    expect(error.message).toContain('may or may not have been done');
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
