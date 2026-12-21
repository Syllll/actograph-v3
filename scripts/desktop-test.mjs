import { assertDesktopTestTag } from './desktop-test/tag.mjs';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const packaged = 'front/dist/electron/Packaged';
const build = JSON.parse(await readFile('front/package.json'));
const sha = process.env.ACTOGRAPH_BUILD_SHA || process.env.GITHUB_SHA ||
  execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
const tag = process.env.GITHUB_REF?.startsWith('refs/tags/')
  ? process.env.GITHUB_REF.slice('refs/tags/'.length)
  : 'v' + build.version + '_desktop-test';
assertDesktopTestTag(tag, build.version);
const [command] = process.argv.slice(2);
assert(['verify', 'upload'].includes(command), 'Use verify or upload');
assert.match(sha, /^[a-f0-9]{40}$/);
assert.equal(build.version, JSON.parse(await readFile('api/package.json')).version);
const files = await readdir(packaged);
const [artifact, ...extra] = files.filter(name => /\.(exe|zip|AppImage)$/i.test(name));
assert(artifact && !extra.length, 'Expected one installer per platform and architecture');
assert.match(artifact, /^ActoGraph-Test-(x64|x86_64|arm64)\.(exe|zip|AppImage)$/);
assert(!files.some(name => /^(latest|beta|alpha).+ya?ml$/.test(name)), 'Unexpected update feed');
const pkg = JSON.parse(await readFile('front/dist/electron/UnPackaged/package.json'));
assert.equal(pkg.name, 'actograph-test');
assert.equal(pkg.version, build.version);
const unpacked = files.find(name => /-unpacked$|^mac(-arm64)?$/.test(name));
assert(unpacked, 'Missing unpacked build');
const resources = join(packaged, unpacked, process.platform === 'darwin'
  ? 'ActoGraph Test.app/Contents/Resources' : 'resources');
assert(!existsSync(join(resources, 'app-update.yml')), 'Unexpected updater');
const env = (await readFile(join(resources, 'src-electron/extra-resources/api/.env'), 'utf8')).replace(/\r\n/g, '\n');
assert(env.trim() === 'ACTOGRAPH_DESKTOP_CHANNEL=test\nDB_TYPE=better-sqlite3\nDB_NAME=actograph.sqlite',
  'Unexpected backend configuration in test package');
const file = join(packaged, artifact);
const {size} = await stat(file);
assert(size > 0);
const hash = createHash('sha256');
for await (const chunk of createReadStream(file)) hash.update(chunk);
const updateBuild = process.env.ACTOGRAPH_TEST_UPDATES === '1';
const target = process.platform + '-' + process.arch;
let feed;
if (updateBuild) {
  const targets = JSON.parse(await readFile('front/src-electron/test-targets.json', 'utf8'));
  assert.equal(artifact, targets[target], 'Native target and package name must agree');
  if (process.platform === 'win32') {
    // NSIS itself may be 32-bit. Check the installed Electron executable.
    const exe = await readFile(join(packaged, unpacked, 'ActoGraph Test.exe'));
    const pe = exe.readUInt32LE(0x3c);
    assert.equal(exe.readUInt32LE(pe), 0x4550, 'Invalid Windows executable');
    assert.equal(exe.readUInt16LE(pe + 4), 0x8664, 'Expected Windows x64');
  } else if (process.platform === 'darwin') {
    const plist = join(resources, '../Info.plist');
    const info = key => execFileSync('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist],
      { encoding: 'utf8' }).trim();
    assert.equal(info('CFBundleIdentifier'), 'com.symalgo.actograph-v3.test');
    assert.equal(info('CFBundleShortVersionString'), build.version);
    const binary = join(resources, '../MacOS', info('CFBundleExecutable'));
    execFileSync('/usr/bin/lipo', [binary, '-verify_arch', process.arch === 'arm64' ? 'arm64' : 'x86_64']);
  }
  const main = await readFile('front/dist/electron/UnPackaged/electron-main.js', 'utf8');
  const publicKey = (await readFile('front/desktop-test-public.pem', 'utf8')).split('\n')[1].trim();
  assert(main.includes(publicKey) && main.includes('desktop-test/') && main.includes(artifact), 'Missing private Test updater');
  const feeds = new Set(main.match(/feed-[a-f0-9]{64}/g));
  assert.equal(feeds.size, 1, 'Expected one private Test feed in the main process');
  [feed] = feeds;
}
const manifest = {
  ...(updateBuild && { channel: 'test-' + target, feedHash: createHash('sha256').update(feed).digest('hex') }),
  tag, sha, version: build.version, product: 'ActoGraph Test', platform: process.platform,
  artifact, size, sha256: hash.digest('hex'), run: process.env.GITHUB_RUN_ID || 'local',
};
const metadata = file + '.json';
// The link belongs only in the encrypted handoff. Log its fingerprint for the publisher.
await writeFile(metadata, JSON.stringify({ ...manifest, feed }, null, 2) + '\n', { mode: 0o600 });
console.log(manifest);
if (command === 'upload') {
  // A private HTTPS PUT endpoint with immutable object paths is required.
  assert.equal(process.env.GITHUB_REF, 'refs/tags/' + tag);
  assert.equal(process.env.ACTOGRAPH_DESKTOP_CHANNEL, 'test');
  const base = new URL(process.env.DESKTOP_TEST_UPLOAD_URL);
  const token = process.env.DESKTOP_TEST_UPLOAD_TOKEN;
  assert(token && base.protocol === 'https:' && !base.username && !base.password && !base.search && !base.hash);
  for (const path of [file, metadata]) {
    const url = new URL(base);
    url.pathname = base.pathname.replace(/\/$/, '') + '/' + tag + '/' + sha + '/' + basename(path);
    const response = await fetch(url, {
      method: 'PUT', redirect: 'error', body: createReadStream(path), duplex: 'half',
      signal: AbortSignal.timeout(600000),
      headers: {
        Authorization: 'Bearer ' + token, 'If-None-Match': '*',
        'Content-Length': String((await stat(path)).size),
        'Content-Type': path === metadata ? 'application/json' : 'application/octet-stream',
      },
    });
    if (!response.ok) throw new Error('Private upload failed (' + response.status + ')');
  }
}
