import { createHash, generateKeyPairSync, sign } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { get } from 'https';
import { readRelease, TestDesktopUpdates, testTarget } from '../test-desktop-updates';

jest.mock('https', () => ({ get: jest.fn() }));

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const key = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const binary = Buffer.from('new test binary');
const release = {
  channel: 'test-linux-x64',
  version: '3.1.10',
  artifact: 'ActoGraph-Test-x86_64.AppImage',
  size: binary.length,
  sha256: createHash('sha256').update(binary).digest('hex'),
};
function signed(fields = {}) {
  const payload = JSON.stringify({ ...release, ...fields });
  const signature = sign(null, Buffer.from(payload), privateKey).toString('base64');
  return JSON.stringify({ payload, signature });
}

test('accepts only strictly newer numeric releases signed for Test Linux x64', () => {
  expect(readRelease(signed(), key, '3.1.9', 'linux-x64')).toEqual(release);
  expect(readRelease(signed(), key, '3.1.10', 'linux-x64')).toBeUndefined();
  expect(readRelease(signed(), key, '3.2.0', 'linux-x64')).toBeUndefined();
  expect(() => readRelease(signed().replace('3.1.10', '3.1.11'), key, '3.1.9', 'linux-x64')).toThrow();
  for (const fields of [
    { channel: 'production' }, { artifact: 'https://other.invalid/app' },
    { version: '../app' }, { size: 0 }, { sha256: '' },
  ]) expect(() => readRelease(signed(fields), key, '3.1.9', 'linux-x64')).toThrow();
});

describe('private update transport', () => {
  let profile: string;
  let image: string;
  let client: TestDesktopUpdates;
  const mockGet = get as jest.Mock;
  function response(data: Buffer | string, statusCode = 200) {
    mockGet.mockImplementationOnce((url, options, callback) => {
      const stream = Object.assign(Readable.from([typeof data === 'string' ? Buffer.from(data) : data]), { statusCode });
      callback(stream);
      return stream;
    });
  }

  beforeEach(() => {
    mockGet.mockReset();
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'test-update-'));
    image = path.join(profile, release.artifact);
    fs.writeFileSync(image, 'old');
    fs.writeFileSync(path.join(profile, 'update-reader'), 'a'.repeat(64));
    client = new TestDesktopUpdates(image, profile, '3.1.9', key, 'linux-x64');
  });
  afterEach(() => fs.rmSync(profile, { recursive: true, force: true }));

  it.each([
    ['win32', 'x64', 'ActoGraph-Test-x64.exe'],
    ['darwin', 'x64', 'ActoGraph-Test-x64.zip'],
    ['darwin', 'arm64', 'ActoGraph-Test-arm64.zip'],
  ])('isolates %s %s and pins the download to the approved version', async (platform, arch, artifact) => {
    const target = testTarget(platform, arch);
    client = new TestDesktopUpdates(undefined, profile, '3.1.9', key, target);
    const envelope = signed({ channel: 'test-' + target, artifact });
    for (const other of ['linux-x64', 'win32-x64', 'darwin-x64', 'darwin-arm64']) {
      if (target !== other) expect(() => readRelease(envelope, key, '3.1.9', other)).toThrow();
    }
    response(envelope);
    response(binary);
    expect(await client.check()).toBe('3.1.10');
    expect(await client.check()).toBe('3.1.10');
    await client.download(jest.fn());
    const base = 'https://test-web-api.actograph.io/desktop-test/' + target + '/';
    expect(mockGet.mock.calls.map(([url]) => url)).toEqual([base + 'current.json', base + '3.1.10/' + artifact]);
    const staged = await client.verifyPending();
    expect(path.basename(staged)).toBe(artifact);
    expect(() => client.installLinux()).toThrow();
    fs.writeFileSync(staged, 'tampered');
    await expect(client.verifyPending()).rejects.toThrow('changed');
    expect(fs.existsSync(staged)).toBe(false);
  });

  it('only replaces reader credentials after checking the signed feed', async () => {
    const next = path.join(profile, 'imported');
    fs.writeFileSync(next, 'b'.repeat(64) + '\r\n');
    response('', 401);
    await expect(client.importReader(next)).rejects.toThrow('401');
    expect(fs.readFileSync(client.readerFile, 'utf8')).toBe('a'.repeat(64));
    response(signed({ channel: 'test-win32-x64' }));
    await expect(client.importReader(next)).rejects.toThrow('Invalid Test release');
    expect(fs.readFileSync(client.readerFile, 'utf8')).toBe('a'.repeat(64));
    response(signed());
    expect(await client.importReader(next)).toBe('3.1.10');
    expect(fs.readFileSync(client.readerFile, 'utf8')).toBe('b'.repeat(64));
    expect(mockGet.mock.calls[2][1].auth).toBe('linux:' + 'b'.repeat(64));
    if (process.platform !== 'win32') expect(fs.statSync(client.readerFile).mode & 0o077).toBe(0);
  });

  it('leaves NSIS its file until the next launch, then removes only the owned installer', async () => {
    client = new TestDesktopUpdates(undefined, profile, '3.1.9', key, 'win32-x64');
    response(signed({ channel: 'test-win32-x64', artifact: 'ActoGraph-Test-x64.exe' }));
    response(binary);
    await client.check();
    await client.download(jest.fn());
    const staged = await client.verifyPending();
    client.handOffWindows();
    client.dispose();
    expect(fs.readFileSync(staged)).toEqual(binary);
    client.cleanPreviousDownloads();
    expect(fs.existsSync(staged)).toBe(false);
    expect(fs.readFileSync(image, 'utf8')).toBe('old');
  });

  it('never routes unsupported architectures to a different feed', () => {
    expect(() => testTarget('win32', 'arm64')).toThrow();
    expect(() => testTarget('darwin', 'ia32')).toThrow();
  });

  it.each([302, 401, 403, 500])('stops at HTTP %i with no redirect or fallback', async (status) => {
    response('', status);
    await expect(client.check()).rejects.toThrow(String(status));
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(image, 'utf8')).toBe('old');
  });

  it('only replaces the test image after explicit installation', async () => {
    response(signed());
    response(binary);
    expect(await client.check()).toBe('3.1.10');
    expect(mockGet).toHaveBeenCalledTimes(1);
    await client.download(jest.fn());
    expect(mockGet.mock.calls.map(([url]) => url)).toEqual([
      'https://test-web-api.actograph.io/desktop-test/linux-x64/current.json',
      'https://test-web-api.actograph.io/desktop-test/linux-x64/3.1.10/' + release.artifact,
    ]);
    expect(fs.readFileSync(image, 'utf8')).toBe('old');
    await client.verifyPending();
    expect(client.installLinux()).toBe(image);
    expect(fs.readFileSync(image)).toEqual(binary);
    expect(fs.readdirSync(profile)).toHaveLength(2);
  });

  it('cleans up a declined installation and refuses a stable target', async () => {
    response(signed());
    response(binary);
    await client.check();
    await client.download(jest.fn());
    client.dispose();
    expect(fs.readFileSync(image, 'utf8')).toBe('old');
    expect(fs.readdirSync(profile)).toHaveLength(2);
    const stable = path.join(profile, 'ActoGraph-v3-x86_64.AppImage');
    fs.writeFileSync(stable, 'stable');
    expect(() => new TestDesktopUpdates(stable, profile, '3.1.9', key, 'linux-x64')).toThrow();
  });

  it.each(['short', 'new fake binary', 'oversized test binary'])('rejects bad data: %s', async data => {
    response(signed());
    response(data);
    await client.check();
    const writes = jest.spyOn(fs, 'createWriteStream');
    try {
      await expect(client.download(jest.fn())).rejects.toThrow(
        Buffer.byteLength(data) > binary.length ? 'Oversized Test update' : 'Invalid Test download'
      );
      expect(writes.mock.results[0].value.closed).toBe(true);
    } finally {
      writes.mockRestore();
    }
    expect(fs.readFileSync(image, 'utf8')).toBe('old');
    expect(fs.readdirSync(profile)).toHaveLength(2);
  });
});
