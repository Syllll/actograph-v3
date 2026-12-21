import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const targets = JSON.parse(readFileSync('front/src-electron/test-targets.json'));
for (const [target, artifact] of Object.entries(targets)) {
  test('private promotion ' + target, { skip: process.platform !== 'linux' }, t => {
    const dir = mkdtempSync(join(tmpdir(), 'actograph-promote-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const destination = join(dir, 'server', target);
    mkdirSync(destination, { recursive: true });
    mkdirSync(join(dir, 'front/src-electron'), { recursive: true });
    writeFileSync(join(dir, 'front/src-electron/test-targets.json'), JSON.stringify(targets));
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    writeFileSync(join(dir, 'signing.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
    writeFileSync(join(dir, 'front/desktop-test-public.pem'), publicKey.export({ type: 'spki', format: 'pem' }));

    // Exercise the real promotion commands on a temporary filesystem with no network.
    writeFileSync(join(dir, 'ssh'), `#!/bin/bash
set -eu
[[ "$3" = local && "$4" == *"cd /srv/actograph-test/$TARGET;"* ]]
exec bash -c "$(printf "%s" "$4" | sed "s@/srv/actograph-test@./server@g")"
`, { mode: 0o700 });
    writeFileSync(join(dir, 'scp'), `#!/bin/bash
set -eu
[[ "$3" == "local:/srv/actograph-test/$TARGET/"* ]]
cp "$2" "./server/\${3#local:/srv/actograph-test/}"
`, { mode: 0o700 });
    const makeFeed = version => 'feed-' + createHash('sha256').update(version).digest('hex');
    function publish(version, channel = 'test-' + target, tag = 'desktop-v' + version + '-test', feed = makeFeed(version)) {
      const content = Buffer.from('synthetic ' + version);
      writeFileSync(join(dir, artifact), content);
      writeFileSync(join(dir, artifact + '.json'), JSON.stringify({
        product: 'ActoGraph Test', platform: target.split('-')[0], artifact, version, channel,
        feed, feedHash: createHash('sha256').update(feed).digest('hex'),
        sha: 'a'.repeat(40), tag, size: content.length,
        sha256: createHash('sha256').update(content).digest('hex'),
      }));
      const entry = target === 'linux-x64' ? 'publish-linux.mjs' : 'publish.mjs';
      execFileSync(process.execPath, [fileURLToPath(new URL(entry, import.meta.url)), '.', 'local',
        'signing.pem', ...(target === 'linux-x64' ? [] : [target])], {
        cwd: dir, stdio: 'pipe', env: { PATH: dir + ':' + process.env.PATH, TARGET: target },
      });
    }
    publish('3.1.9');
    publish('3.1.10', undefined, 'v3.1.10_web_desktop-test_mobile');
    const current = () => readFileSync(join(destination, 'current.json'), 'utf8');
    const saved = current();
    for (const version of ['3.1.9', '3.1.10']) {
      const link = join(destination, 'links', makeFeed(version));
      assert.equal(readFileSync(join(link, 'current.json'), 'utf8'), saved);
      assert.equal(readFileSync(join(link, '3.1.10', artifact), 'utf8'), 'synthetic 3.1.10');
      assert(!saved.includes(makeFeed(version)));
    }
    assert.equal(readFileSync(join(dir, 'install-url.txt'), 'utf8').trim(),
      'https://test-web-api.actograph.io/desktop-test/' + target + '/links/' + makeFeed('3.1.10') + '/3.1.10/' + artifact);
    assert.throws(() => publish('3.1.11', undefined, undefined, '../unsafe'));
    const { payload, signature } = JSON.parse(saved);
    assert(verify(null, Buffer.from(payload), publicKey, Buffer.from(signature, 'base64')));
    assert.equal(JSON.parse(payload).channel, 'test-' + target);
    assert.equal(JSON.parse(payload).version, '3.1.10');
    assert.equal(readFileSync(join(destination, '3.1.9', artifact), 'utf8'), 'synthetic 3.1.9');
    assert.throws(() => publish('3.1.10'));
    assert.throws(() => publish('3.1.8'));
    assert.throws(() => publish('3.1.11', 'stable'));
    assert.throws(() => publish('3.1.11', undefined, 'v3.1.11_desktop_mobile'));
    assert.throws(() => publish('3.1.11', undefined, 'v3.1.12_desktop-test'));
    assert.equal(current(), saved);
  });
}
