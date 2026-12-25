import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { RequestListener } from 'node:http';
import { createServer, Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  FetcherNetwork,
  HttpsMetadataFetcher,
  isMetadataUrl,
  MAX_DOCUMENT,
} from './metadata-fetcher';

const URL_OK = 'https://app.example.org/client.json';

/** Un vrai serveur TLS local ; seuls le DNS et le port sont détournés. */
class LocalFetcher extends HttpsMetadataFetcher {
  constructor(protected override readonly network: FetcherNetwork) {
    super();
  }
}

describe('client metadata documents', () => {
  const dir = mkdtempSync(join(tmpdir(), 'actograph-cimd-'));
  let server: Server;
  let network: FetcherNetwork;
  let answer: RequestListener;
  let hits: string[];
  const fetchIt = (over: Partial<FetcherNetwork> = {}, url = URL_OK) =>
    new LocalFetcher({ ...network, ...over }).fetch(url);
  const send =
    (
      body: string,
      headers: Record<string, string> = {},
      status = 200,
    ): RequestListener =>
    (_req, res) =>
      res
        .writeHead(status, { 'content-type': 'application/json', ...headers })
        .end(body);

  beforeAll(async () => {
    const key = join(dir, 'key.pem');
    const cert = join(dir, 'cert.pem');
    execFileSync(
      'openssl',
      // prettier-ignore
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
       '-keyout', key, '-out', cert, '-subj', '/CN=app.example.org',
       '-addext', 'subjectAltName=DNS:app.example.org'],
      { stdio: 'ignore' },
    );
    server = createServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (req, res) => {
        hits.push(`${req.headers.host} ${req.url}`);
        answer(req, res);
      },
    );
    server.on('tlsClientError', () => undefined);
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    network = {
      resolve: async () => ['127.0.0.1'],
      isAllowed: (address) => address === '127.0.0.1',
      port: (server.address() as AddressInfo).port,
      ca: readFileSync(cert, 'utf8'),
      timeout: 1000,
    };
  });
  beforeEach(() => {
    hits = [];
    answer = send('{"client_id":"x"}');
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });

  it('are read over TLS, under their own name', async () => {
    await expect(fetchIt()).resolves.toEqual({ client_id: 'x' });
    expect(hits).toEqual([`app.example.org:${network.port} /client.json`]);
    answer = send('{}', {
      'content-type': 'application/foo+json;charset=utf-8',
    });
    await expect(fetchIt()).resolves.toEqual({});
  });

  it('are refused with a certificate for another name, or untrusted', async () => {
    await expect(
      fetchIt({}, 'https://other.example.org/client.json'),
    ).rejects.toThrow('connection');
    await expect(fetchIt({ ca: undefined })).rejects.toThrow('connection');
    expect(hits).toEqual([]);
  });

  it.each<[string, RequestListener]>([
    ['status', send('{}', { location: 'https://app.example.org/x' }, 302)],
    ['status', send('{}', {}, 307)],
    ['status', send('{}', {}, 404)],
    ['type', send('{}', { 'content-type': 'text/html' })],
    ['encoding', send('{}', { 'content-encoding': 'gzip' })],
    ['json', send('{"a":')],
    ['size', send(JSON.stringify('x'.repeat(MAX_DOCUMENT)))],
  ])('are refused for their %s', async (reason, listener) => {
    answer = listener;
    await expect(fetchIt()).rejects.toThrow(reason);
    // Une redirection n'est pas suivie.
    expect(hits).toHaveLength(1);
  });

  it('are given up when too big, whatever the header says', async () => {
    let sent = 0;
    answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      const timer = setInterval(() => {
        sent += 1024;
        res.write(' '.repeat(1024));
      }, 1);
      res.on('close', () => clearInterval(timer));
    };
    await expect(fetchIt()).rejects.toThrow('size');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const stopped = sent;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toBe(stopped);
  });

  it('have one deadline for everything', async () => {
    const quick = { timeout: 150 };
    // Aucune réponse, puis un octet de temps en temps, puis un DNS muet.
    answer = () => undefined;
    await expect(fetchIt(quick)).rejects.toThrow(/timeout|connection/);
    answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      const timer = setInterval(() => res.write(' '), 20);
      res.on('close', () => clearInterval(timer));
    };
    await expect(fetchIt(quick)).rejects.toThrow(/timeout|connection/);
    await expect(
      fetchIt({ ...quick, resolve: () => new Promise(() => undefined) }),
    ).rejects.toThrow('timeout');
  });

  it('are never asked to an internal address', async () => {
    for (const addresses of [
      [],
      ['10.0.0.1'],
      ['127.0.0.1', '10.0.0.1'],
      ['10.0.0.1', '127.0.0.1'],
    ]) {
      await expect(fetchIt({ resolve: async () => addresses })).rejects.toThrow(
        /dns|address/,
      );
    }
    expect(hits).toEqual([]);
    // Avec le vrai contrôle, l'adresse de ce serveur de test est refusée.
    const strict = new LocalFetcher({ ...network });
    const real = new HttpsMetadataFetcher();
    (strict as any).network.isAllowed = (real as any).network.isAllowed;
    await expect(strict.fetch(URL_OK)).rejects.toThrow('address');
    expect(hits).toEqual([]);
  });

  it('are asked to the address that was checked, even if the DNS changes', async () => {
    let answers = 0;
    const resolve = async () => [++answers === 1 ? '127.0.0.1' : '10.0.0.1'];
    await expect(fetchIt({ resolve })).resolves.toBeDefined();
    expect(answers).toBe(1);
  });

  it('are refused if the socket reached another address', async () => {
    let checks = 0;
    // Admise à la résolution, refusée une fois connectée.
    const isAllowed = () => ++checks === 1;
    await expect(fetchIt({ isAllowed })).rejects.toThrow('address');
    expect(hits).toEqual([]);
  });

  it('uses the standard port, the real DNS and the strict check by default', () => {
    const { network: real } = new HttpsMetadataFetcher() as any;
    expect(real).toMatchObject({ port: 443, timeout: 3000 });
    expect(real.ca).toBeUndefined();
    expect(real.isAllowed('127.0.0.1')).toBe(false);
  });

  it('have an address with a single writing', () => {
    expect(isMetadataUrl(URL_OK)).toBe(true);
    expect(isMetadataUrl('https://app.example.org/a?b=c')).toBe(true);
    for (const url of [
      'http://app.example.org/a',
      'https://APP.example.org/a',
      'https://app.example.org:443/a',
      'https://app.example.org/a#',
      'https://@app.example.org/a',
      'https://2130706433/a',
      'https://0x7f.1/a',
      'https://127.0.0.1/a',
      'https://localhost/a',
    ]) {
      expect([url, isMetadataUrl(url)]).toEqual([url, false]);
    }
  });
});
