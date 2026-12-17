const { execFileSync, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const run = (...args) => execFileSync('bash', ['scripts/release-tag.sh', ...args], {encoding: 'utf8'}).trim();
const parse = tag => Object.fromEntries(run('parse', tag).split('\n').map(line => line.split('=')));

for (const [channel, target, tag] of [
  ['test', 'desktop', 'desktop-v3.1.4-test'],
  ['test', 'web', 'web-v3.1.4-test'],
  ['prod', 'web', 'web-v3.1.4-prod'],
  ['prod', 'desktop', 'prod-v3.1.4'],
  ['preprod', 'desktop', 'preprod-v3.1.4'],
  ['prod', 'mobile', 'prod-v3.1.4-mobile'],
  ['test', 'mobile', 'preprod-v3.1.4-mobile'],
  ['test', 'ios', 'preprod-v3.1.4-ios'],
  ['prod', 'android', 'prod-v3.1.4-android'],
  ['preprod', 'desktop-mobile', 'preprod-v3.1.4-desktop-mobile'],
]) {
  test(tag, () => {
    assert.equal(run('format', channel, target, '3.1.4'), tag);
    const actual = parse(tag);
    assert.equal(actual.VERSION, '3.1.4');
    assert.equal(actual.CANAL, tag.startsWith('preprod-') ? 'preprod' : channel);
    assert.equal(actual.TARGETS, target);
    assert.equal(actual.WEB, String(target === 'web'));
    assert.equal(actual.DESKTOP, String(target.includes('desktop')));
    assert.equal(actual.MOBILE, String(target.includes('mobile') || ['android','ios'].includes(target)));
    assert.equal(actual.ANDROID, String(target.includes('mobile') || target === 'android'));
    assert.equal(actual.IOS, String(target.includes('mobile') || target === 'ios'));
  });
}
test('legacy desktop suffix', () => assert.deepEqual(parse('prod-v3.1.4-desktop'),parse('prod-v3.1.4')));
test('ambiguous and malformed tags fail closed', () => {
  for (const tag of ['prod-v3.1.4-web','web-v3.1.4','desktop-v3.1.4-prod','test-v3.1.4',
    'web-v1.2.3-test-mobile','web-v3.01.4-prod','web-v1.0.0-test\n','preprod-v1.1.1-test']) {
    assert.equal(spawnSync('bash',['scripts/release-tag.sh','parse',tag]).status, 1, tag);
  }
  for (const target of ['desktop-mobile', 'web/test', '']) {
    assert.equal(spawnSync('bash', ['scripts/release-tag.sh','format','test',target,'1.2.3']).status, 1);
  }
});
test('web and desktop test default to preview', () => {
  for (const [channel, target] of [['test','desktop'],['test','web'],['prod','web']]) {
    const output = execFileSync('bash', ['scripts/publish.sh',channel,target,'1.2.3'],{encoding:'utf8'});
    assert(output.startsWith(run('format',channel,target,'1.2.3')+' at '));
  }
});
test('web tags stay out of public release and test packages use private storage', () => {
  const legacy = readFileSync('.github/workflows/publish.yml','utf8');
  assert(!legacy.includes(" - 'web-v"));
  assert(legacy.includes("needs.parse.outputs.canal != 'test' &&"));
  assert(legacy.includes("name: Upload artifacts\n        if: needs.parse.outputs.canal != 'test'"));
  assert(legacy.includes("node scripts/desktop-test.mjs upload"));
});
