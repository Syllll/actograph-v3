import { createHash, generateKeyPairSync, sign } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { get } from 'https';
import { readRelease, TestLinuxUpdates } from '../test-linux-updates';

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
  expect(readRelease(signed(), key, '3.1.9')).toEqual(release);
  expect(readRelease(signed(), key, '3.1.10')).toBeUndefined();
  expect(readRelease(signed(), key, '3.2.0')).toBeUndefined();
  expect(() => readRelease(signed().replace('3.1.10', '3.1.11'), key, '3.1.9')).toThrow();
  for (const fields of [
    { channel: 'production' }, { artifact: 'https://other.invalid/app' },
    { version: '../app' }, { size: 0 }, { sha256: '' },
  ]) expect(() => readRelease(signed(fields), key, '3.1.9')).toThrow();
});

describe('private update transport', () => {
  let profile: string;
  let image: string;
  let client: TestLinuxUpdates;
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
    client = new TestLinuxUpdates(image, profile, '3.1.9', key);
  });
  afterEach(() => fs.rmSync(profile, { recursive: true, force: true }));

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
    expect(client.install()).toBe(image);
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
    expect(() => new TestLinuxUpdates(stable, profile, '3.1.9', key)).toThrow();
  });

  it.each(['short', 'new fake binary', 'oversized test binary'])('rejects bad data: %s', async data => {
    response(signed());
    response(data);
    await client.check();
    await expect(client.download(jest.fn())).rejects.toThrow();
    expect(fs.readFileSync(image, 'utf8')).toBe('old');
    expect(fs.readdirSync(profile)).toHaveLength(2);
  });
});
