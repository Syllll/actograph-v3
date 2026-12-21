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
const tag = 'desktop-v' + build.version + '-test';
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
const env = await readFile(join(resources, 'src-electron/extra-resources/api/.env'), 'utf8');
assert(env.trim() === 'ACTOGRAPH_DESKTOP_CHANNEL=test\nDB_TYPE=better-sqlite3\nDB_NAME=actograph.sqlite',
  'Unexpected backend configuration in test package');
const file = join(packaged, artifact);
const {size} = await stat(file);
assert(size > 0);
const hash = createHash('sha256');
for await (const chunk of createReadStream(file)) hash.update(chunk);
const updateBuild = process.env.ACTOGRAPH_TEST_UPDATES === '1' && process.platform === 'linux';
if (updateBuild) {
  assert.equal(artifact, 'ActoGraph-Test-x86_64.AppImage');
  const main = await readFile('front/dist/electron/UnPackaged/electron-main.js', 'utf8');
  const publicKey = (await readFile('front/desktop-test-public.pem', 'utf8')).split('\n')[1];
  assert(main.includes(publicKey) && main.includes('desktop-test/linux-x64/'), 'Missing private Test updater');
}
const manifest = {
  ...(updateBuild && { channel: 'test-linux-x64' }),
  tag, sha, version: build.version, product: 'ActoGraph Test', platform: process.platform,
  artifact, size, sha256: hash.digest('hex'), run: process.env.GITHUB_RUN_ID || 'local',
};
const metadata = file + '.json';
await writeFile(metadata, JSON.stringify(manifest, null, 2) + '\n');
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
