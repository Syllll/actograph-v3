import { createHash, randomBytes, verify } from 'crypto';
import fs from 'fs';
import { get } from 'https';
import path from 'path';
import { pipeline } from 'stream/promises';
import { Transform } from 'stream';

// This transport is deliberately independent of Chromium and the stable GitHub provider.
// No server-controlled URLs, redirects, proxy fallback or credentials in the renderer.
const origin = 'https://test-web-api.actograph.io/desktop-test/';
const targets: Record<string, string> = require('./test-targets.json');

export function testTarget(platform: string, arch: string): string {
  const name = platform + '-' + arch;
  if (!Object.prototype.hasOwnProperty.call(targets, name))
    throw new Error('Unsupported Test platform');
  return name;
}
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

export function readRelease(data: string, key: string, current: string, target: string): Release | undefined {
  const { payload, signature } = JSON.parse(data);
  if (typeof payload !== 'string' || typeof signature !== 'string' ||
      !verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64')))
    throw new Error('Invalid Test signature');
  const release: Release = JSON.parse(payload);
  if (!targets[target] || release.channel !== 'test-' + target || release.artifact !== targets[target] ||
      !Number.isSafeInteger(release.size) || release.size <= 0 || release.size > maxBytes ||
      typeof release.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(release.sha256) ||
      typeof release.version !== 'string')
    throw new Error('Invalid Test release');
  const installed = segments(current);
  const next = segments(release.version);
  const difference = next.findIndex((value, i) => value !== installed[i]);
  return difference !== -1 && next[difference] > installed[difference] ? release : undefined;
}

async function readPassword(file: string) {
  const stat = await fs.promises.lstat(file);
  if (!stat.isFile() || stat.size > 128) throw new Error('Invalid Test access file');
  const password = (await fs.promises.readFile(file, 'utf8')).trim();
  if (!/^[a-f0-9]{64}$/.test(password)) throw new Error('Invalid Test access');
  return password;
}

async function request(target: string, resource: string, password: string, timeout: number) {
  return new Promise<import('http').IncomingMessage>((resolve, reject) => {
    get(origin + target + '/' + resource, {
      // The initial server account is named linux. It has read access only.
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

export class TestDesktopUpdates {
  private release?: Release;
  private pending?: string;
  private checking?: Promise<string | undefined>;
  private readonly original?: fs.Stats;

  constructor(
    private readonly image: string | undefined,
    private readonly profile: string,
    private readonly current: string,
    private readonly publicKey: string,
    readonly target: string
  ) {
    if (!Object.prototype.hasOwnProperty.call(targets, target)) throw new Error('Unknown Test target');
    if (target !== 'linux-x64') return;
    if (!image || !path.isAbsolute(image) || path.basename(image) !== targets[target])
      throw new Error('Unexpected Test AppImage path');
    this.original = fs.lstatSync(image);
    if (!this.original.isFile())
      throw new Error('Unexpected Test AppImage path');
  }

  get readerFile(): string {
    return path.join(this.profile, 'update-reader');
  }

  async importReader(file: string): Promise<string | undefined> {
    if (this.pending || this.checking) throw new Error('Test update in progress');
    const password = await readPassword(file);
    const release = await this.getManifest(password);
    const temp = this.readerFile + '.' + randomBytes(12).toString('hex');
    await fs.promises.writeFile(temp, password, { mode: 0o600, flag: 'wx' });
    try {
      await fs.promises.rename(temp, this.readerFile);
    } finally {
      await fs.promises.rm(temp, { force: true });
    }
    this.release = release;
    return release?.version;
  }

  cleanPreviousDownloads(): void {
    if (this.original) return;
    for (const entry of fs.readdirSync(this.profile, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^test-installer-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
      const dir = path.join(this.profile, entry.name);
      try {
        fs.rmSync(path.join(dir, targets[this.target]), { force: true });
        fs.rmdirSync(dir);
      } catch {
        // NSIS can still have the file open during the first relaunch.
      }
    }
  }

  check(): Promise<string | undefined> {
    // Bind this session to the release the user was shown, even if a newer
    // manifest is promoted between opening the dialog and clicking download.
    if (this.release) return Promise.resolve(this.release.version);
    this.checking ??= this.fetchRelease().finally(() => { this.checking = undefined; });
    return this.checking;
  }

  private async fetchRelease(): Promise<string | undefined> {
    this.release = await this.getManifest(await readPassword(this.readerFile));
    return this.release?.version;
  }

  private async getManifest(password: string): Promise<Release | undefined> {
    const response = await request(this.target, 'current.json', password, 10000);
    let data = '';
    for await (const chunk of response) {
      data += chunk.toString('ascii');
      if (data.length > 8192) throw new Error('Oversized Test manifest');
    }
    return readRelease(data, this.publicKey, this.current, this.target);
  }

  async download(progress: (transferred: number, total: number) => void): Promise<void> {
    const release = this.release;
    if (!release || this.pending) throw new Error('No Test update available');
    const artifact = targets[this.target];
    const prefix = this.original ? this.image + '.pending-' : path.join(this.profile, 'test-installer-');
    const directory = await fs.promises.mkdtemp(prefix);
    this.pending = path.join(directory, artifact);
    try {
      const response = await request(this.target, release.version + '/' + artifact, await readPassword(this.readerFile), 600000);
      const hash = createHash('sha256');
      let bytes = 0;
      let percent = -1;
      const validate = new Transform({
        transform(chunk, _, done) {
          bytes += chunk.length;
          if (bytes > release.size) return done(new Error('Oversized Test update'));
          hash.update(chunk);
          const next = Math.floor(bytes * 100 / release.size);
          if (next !== percent) progress(bytes, release.size);
          percent = next;
          done(null, chunk);
        },
      });
      const output = fs.createWriteStream(this.pending, { flags: 'wx', mode: 0o600 });
      // On early rejection, pipeline can fail before the file descriptor closes.
      // Windows cannot remove the staging directory while the handle is open.
      const closed = new Promise<void>(resolve => output.once('close', resolve));
      try {
        await pipeline(response, validate, output);
      } finally {
        await closed;
      }
      if (bytes !== release.size || hash.digest('hex') !== release.sha256)
        throw new Error('Invalid Test download');
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  async verifyPending(): Promise<string> {
    if (!this.pending || !this.release) throw new Error('No pending Test update');
    if (!fs.lstatSync(this.pending).isFile()) throw new Error('Invalid pending Test file');
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(this.pending)) hash.update(chunk);
    if (hash.digest('hex') !== this.release.sha256) {
      this.dispose();
      throw new Error('Test update changed');
    }
    return this.pending;
  }

  installLinux(): string {
    if (!this.original || !this.image || !this.pending) throw new Error('No pending Test update');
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

  // The NSIS process owns its executable until it exits. Clean up on the next launch.
  handOffWindows(): void {
    if (this.target !== 'win32-x64' || !this.pending) throw new Error('No Windows installer');
    this.pending = undefined;
  }

  dispose(): void {
    if (this.pending) {
      fs.rmSync(path.dirname(this.pending), { recursive: true, force: true });
      this.pending = undefined;
    }
  }
}
