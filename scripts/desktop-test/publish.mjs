import { assertDesktopTestTag } from './tag.mjs';
// Run from the repository root. Only the signed manifest and installer leave the machine.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, sign, verify } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [directory, host, keyFile, target] = process.argv.slice(2);
assert(directory && host && keyFile, 'Usage: node scripts/desktop-test/publish.mjs DIRECTORY SSH_HOST PRIVATE_KEY TARGET');
assert.match(host, /^[a-zA-Z0-9][a-zA-Z0-9_.@-]*$/);
const targets = JSON.parse(await readFile('front/src-electron/test-targets.json', 'utf8'));
assert(Object.hasOwn(targets, target), 'Unsupported Test channel');
const artifact = targets[target];
const file = join(directory, artifact);
const manifest = JSON.parse(await readFile(file + '.json', 'utf8'));
const { version, sha256, size, sha } = manifest;
assert.equal(manifest.product, 'ActoGraph Test');
assert.equal(manifest.platform, target.split('-')[0]);
assert.equal(manifest.artifact, artifact);
assert.equal(manifest.channel, 'test-' + target);
assert.match(version, /^(0|[1-9]\d{0,7})(\.(0|[1-9]\d{0,7})){2}$/);
assert.match(sha, /^[a-f0-9]{40}$/);
assert.match(sha256, /^[a-f0-9]{64}$/);
assertDesktopTestTag(manifest.tag, version);
const hash = createHash('sha256');
let count = 0;
for await (const chunk of createReadStream(file)) {
  count += chunk.length;
  hash.update(chunk);
}
assert.equal(count, size);
assert(count > 0 && count <= 512 * 1024 * 1024);
assert.equal(hash.digest('hex'), sha256);
const payload = JSON.stringify({ channel: manifest.channel, version, artifact, size, sha256, sha });
const signature = sign(null, Buffer.from(payload), await readFile(keyFile));
assert(verify(null, Buffer.from(payload), await readFile('front/desktop-test-public.pem'), signature));
const envelope = JSON.stringify({ payload, signature: signature.toString('base64') }) + '\n';
await writeFile(join(directory, 'current.json'), envelope);

const root = '/srv/actograph-test/' + target;
const remote = (command, input) => execFileSync('ssh', ['-o', 'BatchMode=yes', host,
  'set -eu; umask 027; cd ' + root + '; ' + command], { input, encoding: 'utf8' });
const stage = remote('mktemp -d .stage-XXXXXXXXXX').trim();
assert.match(stage, /^\.stage-[a-zA-Z0-9]+$/);
execFileSync('scp', ['-B', file, host + ':' + root + '/' + stage + '/' + artifact], { stdio: 'inherit' });
// Check bytes and version again under the promotion lock. The old current.json
// remains live until every file is in place. Keep immutable versions for recovery.
remote(`
  exec 9> .publish.lock
  flock -x 9
  if test -f current.json; then
    python3 -c 'import json, sys
old = json.loads(json.load(open("current.json"))["payload"])["version"]
if tuple(map(int, old.split("."))) >= tuple(map(int, sys.argv[1].split("."))):
    sys.exit("Refusing to overwrite or downgrade Test")' ${version}
  fi
  test ! -e ${version}
  echo "${sha256}  ${stage}/${artifact}" | sha256sum -c -
  cat > ${stage}/manifest.json
  chmod 640 ${stage}/${artifact} ${stage}/manifest.json
  chmod 2750 ${stage}
  mv -T ${stage} ${version}
  ln ${version}/manifest.json ${stage}.json
  mv -Tf ${stage}.json current.json
`, envelope);
console.log('ActoGraph Test ' + target + ' ' + version + ' published privately.');
