const { execFileSync, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const run = (...args) => execFileSync('bash', ['scripts/release-tag.sh', ...args], {encoding: 'utf8'}).trim();
const parse = tag => Object.fromEntries(run('parse', tag).split('\n').map(line => line.split('=')));

// publish.sh refuses a version without changelog: give the previews their own entries.
const withChangelog = (t, ...versions) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-tag-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const text = {title: 'Test', summary: ['Test.'], details: {}};
  for (const version of versions) writeFileSync(join(dir, `${version}.json`),
    JSON.stringify({version, date: '2026-12-24', targets: ['desktop', 'desktop-test', 'web', 'mobile'], fr: text, en: text}));
  return {...process.env, CHANGELOG_DIR: dir};
};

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
test('web and desktop test default to preview', t => {
  const env = withChangelog(t, '1.2.3');
  for (const [channel, target] of [['test','desktop'],['test','web'],['prod','web']]) {
    const output = execFileSync('bash', ['scripts/publish.sh',channel,target,'1.2.3'],{encoding:'utf8',env});
    assert(output.startsWith(run('format',channel,target,'1.2.3')+' at '));
  }
});
test('a suffix belongs only to its own destination', () => {
  const mixed = parse('v3.1.6_mobile_desktop-test_web');
  assert.equal(mixed.VERSION, '3.1.6');
  assert.equal(mixed.CANAL, undefined);
  assert.equal(mixed.DESKTOP_TEST, 'true');
  assert.equal(mixed.DESKTOP_STABLE, 'false');
  assert.equal(mixed.MOBILE_CHANNEL, 'prod');
  assert.equal(mixed.ANDROID, 'true');
  assert.equal(mixed.IOS, 'true');
  assert.equal(mixed.WEB_CHANNEL, 'prod');
  for (const targets of ['web_mobile_desktop-test', 'desktop-test_web_mobile']) {
    assert.deepEqual(parse('v3.1.6_' + targets), { ...mixed, TARGETS: targets });
  }
});
test('explicit targets can be combined or used alone', t => {
  const env = withChangelog(t, '3.1.6');
  for (const targets of ['desktop', 'desktop-test', 'mobile', 'web', 'android', 'ios',
    'desktop_desktop-test', 'android_web', 'web_ios_android', 'mobile_desktop_web']) {
    const tag = 'v3.1.6_' + targets;
    const selected = targets.split('_');
    const actual = parse(tag);
    const has = target => selected.includes(target);
    assert.equal(actual.DESKTOP_STABLE, String(has('desktop')));
    assert.equal(actual.DESKTOP_TEST, String(has('desktop-test')));
    assert.equal(actual.DESKTOP, String(has('desktop') || has('desktop-test')));
    assert.equal(actual.WEB, String(has('web')));
    assert.equal(actual.ANDROID, String(has('mobile') || has('android')));
    assert.equal(actual.IOS, String(has('mobile') || has('ios')));
    assert(execFileSync('bash', ['scripts/publish.sh', tag], {encoding:'utf8', env}).startsWith(tag + ' at '));
  }
});
test('reject the entire list on unsupported, repeated or malformed selections', () => {
  for (const tag of ['v3.1.6', 'v3.1.6_', 'v3.1.6_mobile_', 'v3.1.6_mobile__desktop',
    'v3.1.6_desktop_mobile-test', 'v3.1.6_mobile_desktop_web-test', 'v3.1.6_test',
    'v3.1.6_desktop-prod', 'v3.1.6_desktop-test_desktop-test', 'v3.1.6_desktop_desktop',
    'v3.1.6_ios_mobile', 'v3.1.6_mobile_android', 'v3.1.6_web_web', 'v3.01.6_web',
    'v3.1.6_desktop_unknown', 'v3.1.6_web\n', 'v3.100.0_mobile', 'v3.1.100_desktop_ios']) {
    assert.equal(spawnSync('bash', ['scripts/release-tag.sh', 'parse', tag]).status, 1, tag);
    assert.equal(spawnSync('bash', ['scripts/publish.sh', tag]).status, 1, tag);
  }
});
test('workflow expands the selected desktop builds and isolates private artifacts', () => {
  const workflow = readFileSync('.github/workflows/publish.yml', 'utf8');
  const step = workflow.split('      - name: Parse release tag')[1].split('run: |')[1].split('\n\n')[0];
  for (const [tag, channels, mobile, web] of [
    ['v3.1.6_web', [], '', 'true'],
    ['v3.1.6_mobile_desktop-test_web', ['test'], 'prod', 'true'],
    ['v3.1.6_desktop_desktop-test', ['prod', 'test'], '', 'false'],
    ['v3.1.6_desktop_mobile', ['prod'], 'prod', 'false'],
    ['desktop-v3.1.6-test', ['test'], '', 'false'],
    ['preprod-v3.1.6-mobile', [], 'preprod', 'false'],
  ]) {
    const out = execFileSync('bash', ['-c', `GITHUB_OUTPUT=$(mktemp)
      trap 'rm -f "$GITHUB_OUTPUT"' EXIT
      ${step}
      cat "$GITHUB_OUTPUT"`], {encoding: 'utf8',
      env: {...process.env, GITHUB_REF_NAME: tag}});
    const result = Object.fromEntries(out.trim().split('\n').map(line => line.split('=')));
    assert.deepEqual(JSON.parse(result.desktop_channels), channels);
    assert.equal(result.desktop_stable, String(channels.includes('prod')));
    assert.equal(result.mobile_channel, mobile);
    assert.equal(result.web, web);
  }
  assert(workflow.includes(" - 'v*_*'"));
  assert(workflow.includes("needs.parse.outputs.desktop_stable == 'true' &&"));
  assert(workflow.includes("name: Upload artifacts\n        if: matrix.channel == 'prod'"));
  assert(workflow.includes("bash scripts/desktop-test/deliver.sh"));
  assert(workflow.includes("path: sealed/*.gpg"));
  assert(workflow.includes("needs.authorize-test.result == 'success'"));
  assert(workflow.includes("git merge-base --is-ancestor HEAD origin/main"));
  assert(workflow.includes("uses: ./.github/workflows/web-deploy.yml"));
});
