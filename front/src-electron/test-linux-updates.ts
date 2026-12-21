import { createHash, verify } from 'crypto';
import fs from 'fs';
import { get } from 'https';
import path from 'path';
import { pipeline } from 'stream/promises';
import { Transform } from 'stream';

// This transport is deliberately independent of Chromium and the stable GitHub provider.
// No server-controlled URLs, redirects, proxy fallback or credentials in the renderer.
const origin = 'https://test-web-api.actograph.io/desktop-test/linux-x64/';
const artifact = 'ActoGraph-Test-x86_64.AppImage';
const maxBytes = 512 * 1024 * 1024;

interface Release {
  channel: string;
  version: string;
  artifact: string;
  size: number;
  sha256: string;
}

function segments(version: string): number[] {
  if (!/^(0|[1-9]\d{0,7})(\.(0|[1-9]\d{0,7})){2}$/.test(version))
    throw new Error('Invalid Test version');
  return version.split('.').map(Number);
}

export function readRelease(data: string, key: string, current: string): Release | undefined {
  const { payload, signature } = JSON.parse(data);
  if (typeof payload !== 'string' || typeof signature !== 'string' ||
      !verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64')))
    throw new Error('Invalid Test signature');
  const release: Release = JSON.parse(payload);
  if (release.channel !== 'test-linux-x64' || release.artifact !== artifact ||
      !Number.isSafeInteger(release.size) || release.size <= 0 || release.size > maxBytes ||
      typeof release.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(release.sha256) ||
      typeof release.version !== 'string')
    throw new Error('Invalid Test release');
  const installed = segments(current);
  const next = segments(release.version);
  const difference = next.findIndex((value, i) => value !== installed[i]);
  return difference !== -1 && next[difference] > installed[difference] ? release : undefined;
}

async function request(resource: string, profile: string, timeout: number) {
  const password = (await fs.promises.readFile(path.join(profile, 'update-reader'), 'utf8')).trim();
  if (!/^[a-f0-9]{64}$/.test(password)) throw new Error('Invalid Test access');
  return new Promise<import('http').IncomingMessage>((resolve, reject) => {
    get(origin + resource, {
      auth: 'linux:' + password,
      signal: AbortSignal.timeout(timeout),
      rejectUnauthorized: true,
      headers: { 'Cache-Control': 'no-cache' },
    }, (response) => {
      if (response.statusCode === 200) resolve(response);
      else {
        response.destroy();
        reject(new Error('Test update HTTP ' + response.statusCode));
      }
    }).on('error', reject);
  });
}

export class TestLinuxUpdates {
  private release?: Release;
  private pending?: string;
  private checking?: Promise<string | undefined>;
  private readonly original: fs.Stats;

  constructor(
    private readonly image: string,
    private readonly profile: string,
    private readonly current: string,
    private readonly publicKey: string
  ) {
    this.original = fs.lstatSync(image);
    if (!path.isAbsolute(image) || path.basename(image) !== artifact || !this.original.isFile())
      throw new Error('Unexpected Test AppImage path');
  }

  check(): Promise<string | undefined> {
    // Bind this session to the release the user was shown, even if a newer
    // manifest is promoted between opening the dialog and clicking download.
    if (this.release) return Promise.resolve(this.release.version);
    this.checking ??= this.fetchRelease().finally(() => { this.checking = undefined; });
    return this.checking;
  }

  private async fetchRelease(): Promise<string | undefined> {
    const response = await request('current.json', this.profile, 10000);
    let data = '';
    for await (const chunk of response) {
      data += chunk.toString('ascii');
      if (data.length > 8192) throw new Error('Oversized Test manifest');
    }
    this.release = readRelease(data, this.publicKey, this.current);
    return this.release?.version;
  }

  async download(progress: (transferred: number, total: number) => void): Promise<void> {
    const release = this.release;
    if (!release || this.pending) throw new Error('No Test update available');
    const directory = await fs.promises.mkdtemp(this.image + '.pending-');
    this.pending = path.join(directory, artifact);
    try {
      const response = await request(release.version + '/' + artifact, this.profile, 600000);
      const hash = createHash('sha256');
      let bytes = 0;
      let percent = -1;
      await pipeline(response, new Transform({
        transform(chunk, _, done) {
          bytes += chunk.length;
          if (bytes > release.size) return done(new Error('Oversized Test update'));
          hash.update(chunk);
          const next = Math.floor(bytes * 100 / release.size);
          if (next !== percent) progress(bytes, release.size);
          percent = next;
          done(null, chunk);
        },
      }), fs.createWriteStream(this.pending, { flags: 'wx', mode: 0o600 }));
      if (bytes !== release.size || hash.digest('hex') !== release.sha256)
        throw new Error('Invalid Test download');
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  async verifyPending(): Promise<void> {
    if (!this.pending || !this.release) throw new Error('No pending Test update');
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(this.pending)) hash.update(chunk);
    if (hash.digest('hex') !== this.release.sha256) {
      this.dispose();
      throw new Error('Test update changed');
    }
  }

  install(): string {
    if (!this.pending) throw new Error('No pending Test update');
    const target = fs.lstatSync(this.image);
    if (target.dev !== this.original.dev || target.ino !== this.original.ino ||
        target.ctimeMs !== this.original.ctimeMs || !fs.lstatSync(this.pending).isFile())
      throw new Error('Test AppImage changed');
    fs.chmodSync(this.pending, 0o755);
    // Stage alongside the running image so the replacement is a single atomic rename.
    fs.renameSync(this.pending, this.image);
    this.dispose();
    return this.image;
  }

  dispose(): void {
    if (this.pending) {
      fs.rmSync(path.dirname(this.pending), { recursive: true, force: true });
      this.pending = undefined;
    }
  }
}
