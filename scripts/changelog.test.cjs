const { execFileSync, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repo = path.join(__dirname, '..');
const script = path.join(__dirname, 'changelog.sh');
const tempDir = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'changelog-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const entry = (version, ...targets) => ({
  version, date: '2026-12-24', targets: targets.length ? targets : ['desktop-test'],
  fr: { title: 'Titre', summary: ['Une phrase.'], details: { added: ['Un ajout.'] } },
  en: { title: 'Title', summary: ['A sentence.'], details: { added: ['An addition.'] } },
});
const write = (dir, value, name = value.version) =>
  fs.writeFileSync(path.join(dir, `${name}.json`), typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
// Run from another directory on purpose: the script must not depend on it.
const runWith = (env, ...args) => spawnSync('bash', [script, ...args], {
  encoding: 'utf8', cwd: os.tmpdir(), env: { ...process.env, ...env },
});
const run = (dir, ...args) => runWith({ CHANGELOG_DIR: dir }, ...args);
const accept = (dir, ...args) => {
  const result = run(dir, ...args);
  assert.equal(result.status, 0, `${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
};
const refuse = (dir, message, ...args) => {
  const result = run(dir, ...args);
  assert.notEqual(result.status, 0, args.join(' '));
  assert.match(result.stderr, message);
};

test('check requires each requested target', t => {
  const dir = tempDir(t);
  write(dir, entry('3.1.16'));
  write(dir, entry('3.2.0', 'desktop', 'web'));
  accept(dir, 'check', '3.1.16');
  accept(dir, 'check', '3.1.16', 'desktop-test');
  accept(dir, 'check', '3.2.0');
  accept(dir, 'check', '3.2.0', 'web', 'desktop');
  // A test entry never becomes a release for everyone: the message says why.
  for (const target of ['desktop', 'web'])
    refuse(dir, new RegExp(`3\\.1\\.16\\.json does not list the target "${target}" \\(it lists: desktop-test\\)\\.\n.*new version number`),
      'check', '3.1.16', target);
  refuse(dir, /does not list the target "desktop-test" \(it lists: desktop web\)\.\nAdd "desktop-test" to its "targets"/,
    'check', '3.2.0', 'desktop', 'desktop-test');
  refuse(dir, /does not list the target "mobile"/, 'check', '3.2.0', 'mobile');
  refuse(dir, /Create changelog\/3\.1\.17\.json \(format: changelog\/README\.md\)/, 'check', '3.1.17');
  refuse(dir, /Create changelog\/3\.1\.17\.json with "targets": \["desktop", "web"\]/, 'check', '3.1.17', 'desktop', 'web');
  refuse(dir, /Invalid version/, 'check', '../3.1.16');
  refuse(dir, /Invalid version/, 'check', '3.01.16');
  refuse(dir, /Invalid target: prod/, 'check', '3.1.16', 'prod');
  refuse(dir, /Invalid target: stable/, 'check', '3.1.16', 'stable');
  refuse(dir, /Usage/, 'check');
  refuse(dir, /Usage/);
});

test('check refuses every kind of invalid entry', t => {
  const dir = tempDir(t);
  const cases = [
    [/version must be/, e => { e.version = '3.1.15'; }],
    [/date must be/, e => { e.date = '24/12/2026'; }],
    [/date must be/, e => { e.date = '2026-02-30'; }],
    [/date must be/, e => { delete e.date; }],
    [/targets must be a non-empty list/, e => { delete e.targets; }],
    [/targets must be a non-empty list/, e => { e.targets = []; }],
    [/targets must be a non-empty list/, e => { e.targets = 'desktop'; }],
    [/targets\[1\] must be one of desktop, desktop-test, web, mobile/, e => { e.targets = ['web', 'prod']; }],
    [/targets\[0\] must be one of/, e => { e.targets = [3]; }],
    [/targets must not list a target twice/, e => { e.targets = ['web', 'desktop', 'web']; }],
    [/channel is not a known field/, e => { e.channel = 'test'; }],
    [/en must be an object/, e => { delete e.en; }],
    [/fr\.title must be a string/, e => { delete e.fr.title; }],
    [/fr\.title must not be empty/, e => { e.fr.title = ''; }],
    [/en\.title must not be empty/, e => { e.en.title = '  '; }],
    [/fr\.title must be a single line/, e => { e.fr.title = 'a\nb'; }],
    [/fr\.summary must not be empty/, e => { e.fr.summary = []; }],
    [/fr\.summary must be a list/, e => { e.fr.summary = 'texte'; }],
    [/en\.summary\[1\] must not be empty/, e => { e.en.summary.push(''); }],
    [/fr\.details must be an object/, e => { delete e.fr.details; }],
    [/fr\.details\.removed is not a known field/, e => { e.fr.details.removed = ['x']; }],
    [/fr\.details\.fixed must be a list/, e => { e.fr.details.fixed = 'x'; }],
    [/en\.details\.added\[0\] must be a string/, e => { e.en.details.added = [1]; }],
    [/target is not a known field/, e => { e.target = 'desktop'; }],
  ];
  for (const [message, change] of cases) {
    const value = entry('3.1.16');
    change(value);
    write(dir, value, '3.1.16');
    refuse(dir, message, 'check', '3.1.16');
  }
  for (const [text, message] of [
    ['{', /could not be read as JSON/],
    ['', /one JSON object/],
    ['[]', /one JSON object/],
    ['\ufeff' + JSON.stringify(entry('3.1.16')), /byte order mark/],
    [JSON.stringify(entry('3.1.16')).repeat(2), /one JSON object/],
    [Buffer.from(JSON.stringify(entry('3.1.16')).replace('Une phrase', 'Une phras\xe9'), 'latin1'),
      /fr\.summary\[0\] must be valid UTF-8/],
  ]) {
    write(dir, text, '3.1.16');
    refuse(dir, message, 'check', '3.1.16');
  }
});

test('length limits are those of the core package', t => {
  const dir = tempDir(t);
  const types = fs.readFileSync(path.join(repo, 'packages/core/src/changelog/types.ts'), 'utf8');
  const limit = name => Number(types.match(new RegExp(`${name}: (\\d+)`))[1]);
  const fill = (extraLength, extraItems) => {
    const value = entry('3.1.16');
    value.fr.title = 'é'.repeat(limit('titleLength') + extraLength);
    value.fr.summary = Array(limit('summaryItems') + extraItems)
      .fill('é'.repeat(limit('summaryItemLength') + extraLength));
    value.fr.details.fixed = Array(limit('detailItems') + extraItems)
      .fill('é'.repeat(limit('detailItemLength') + extraLength));
    write(dir, value);
  };
  fill(0, 0);
  accept(dir, 'check', '3.1.16');
  fill(1, 0);
  for (const field of ['title', 'summary\\[0\\]', 'details\\.fixed\\[0\\]'])
    refuse(dir, new RegExp(`fr\\.${field} must not exceed`), 'check', '3.1.16');
  fill(0, 1);
  for (const field of ['summary', 'details\\.fixed'])
    refuse(dir, new RegExp(`fr\\.${field} must not exceed \\d+ items`), 'check', '3.1.16');

  // JavaScript counts an emoji as two.
  const value = entry('3.1.16');
  value.fr.title = 'a'.repeat(limit('titleLength') - 2) + '😀';
  write(dir, value);
  accept(dir, 'check', '3.1.16');
  value.fr.title = 'a'.repeat(limit('titleLength') - 1) + '😀';
  write(dir, value);
  refuse(dir, /fr\.title must not exceed/, 'check', '3.1.16');
});

// Same characters as in packages/core/src/__tests__/changelog/validate.test.ts.
test('check refuses the same characters as the core package', t => {
  const dir = tempDir(t);
  const title = text => {
    const value = entry('3.1.16');
    value.fr.title = text;
    write(dir, value);
  };
  for (const code of [0x00, 0x1f, 0x7f, 0x80, 0x85, 0x9f, 0x2028, 0x2029, 0x202a, 0x202e, 0x2066, 0x2069]) {
    title(`a${String.fromCharCode(code)}b`);
    refuse(dir, /fr\.title must be a single line/, 'check', '3.1.16');
  }
  for (const code of [0xa0, 0x2027, 0x202f, 0x2065, 0x206a, 0xfeff]) {
    title(`a${String.fromCharCode(code)}b`);
    accept(dir, 'check', '3.1.16');
  }
  for (const code of [0x09, 0x20, 0xa0, 0x1680, 0x2000, 0x200a, 0x2028, 0x202f, 0x205f, 0x3000, 0xfeff]) {
    const space = String.fromCharCode(code);
    for (const text of [`${space}a`, `a${space}`]) {
      title(text);
      refuse(dir, /fr\.title must not be empty or padded/, 'check', '3.1.16');
    }
  }
});

test('the known targets are those of the core package', () => {
  const types = fs.readFileSync(path.join(repo, 'packages/core/src/changelog/types.ts'), 'utf8');
  const core = types.match(/CHANGELOG_TARGETS = \[(.*)\] as const/)[1].replace(/['\s]/g, '').split(',');
  const shell = fs.readFileSync(script, 'utf8').match(/^knownTargets=\((.*)\)$/m)[1].split(' ');
  assert.deepEqual(shell, core);
});

test('check-tag requires every target the tag publishes', t => {
  const dir = tempDir(t);
  const check = (tag, version) => ['check-tag', tag.replace('%', version)];
  write(dir, entry('3.1.1', 'desktop-test'));
  write(dir, entry('3.1.2', 'desktop'));
  write(dir, entry('3.1.3', 'web'));
  write(dir, entry('3.1.4', 'mobile'));
  write(dir, entry('3.1.5', 'desktop', 'desktop-test', 'web', 'mobile'));
  const accepted = {
    '3.1.1': ['v%_desktop-test', 'desktop-v%-test'],
    '3.1.2': ['v%_desktop', 'prod-v%', 'prod-v%-desktop'],
    '3.1.3': ['v%_web', 'web-v%-prod'],
    '3.1.4': ['v%_mobile', 'v%_android', 'v%_ios', 'prod-v%-mobile', 'preprod-v%-ios'],
  };
  const combined = ['v%_desktop_desktop-test', 'v%_desktop-test_web', 'v%_mobile_desktop-test', 'v%_desktop_web_mobile',
    'prod-v%-desktop-mobile'];
  // A legacy preprod desktop build and a test web deployment are published to no one:
  // any entry will do.
  const preprod = ['preprod-v%', 'preprod-v%-desktop', 'web-v%-test'];
  for (const [version, tags] of Object.entries(accepted)) {
    for (const [other, otherTags] of Object.entries(accepted)) for (const tag of otherTags) {
      if (other === version) accept(dir, ...check(tag, version));
      else refuse(dir, /does not list the target/, ...check(tag, version));
    }
    for (const tag of combined) refuse(dir, /does not list the target/, ...check(tag, version));
    for (const tag of preprod) accept(dir, ...check(tag, version));
    assert.ok(tags.length);
  }
  for (const tag of [...Object.values(accepted).flat(), ...combined, ...preprod, 'preprod-v%-desktop-mobile'])
    accept(dir, ...check(tag, '3.1.5'));
  refuse(dir, /does not list the target "mobile"/, ...check('preprod-v%-desktop-mobile', '3.1.2'));
  refuse(dir, /new version number/, ...check('v%_desktop', '3.1.1'));
  // A mixed tag on a test entry needs its other target, not another number.
  const mixed = run(dir, ...check('v%_desktop-test_web', '3.1.1'));
  assert.match(mixed.stderr, /Add "web" to its "targets"/);
  assert.doesNotMatch(mixed.stderr, /new version number/);

  // Without an entry: desktop and web are refused, mobile alone goes through.
  for (const tag of [...accepted['3.1.1'], ...accepted['3.1.2'], ...accepted['3.1.3'], ...combined, ...preprod])
    refuse(dir, /No changelog for version 3\.2\.1/, ...check(tag, '3.2.1'));
  refuse(dir, /with "targets": \["desktop", "web", "mobile"\]/, ...check('v%_desktop_web_mobile', '3.2.1'));
  for (const tag of accepted['3.1.4'])
    assert.match(accept(dir, ...check(tag, '3.2.1')), /No changelog required for mobile tag/);
  for (const tag of ['v3.2.0', 'v3.2.0_unknown', 'v3.2.0_web_web'])
    refuse(dir, /Cannot check the changelog/, 'check-tag', tag);
});

test('feed sorts versions numerically and refuses any invalid file', t => {
  const dir = tempDir(t);
  const output = path.join(tempDir(t), 'changelog.json');
  refuse(dir, /No changelog entry/, 'feed', output);
  const newestFirst = ['10.0.0', '3.10.0', '3.2.0', '3.1.10', '3.1.9', '3.1.2'];
  for (const version of [...newestFirst].sort()) write(dir, entry(version));
  accept(dir, 'feed', output);
  const published = (version, channel, ...targets) => {
    const { date, fr, en } = entry(version);
    return { version, date, targets, channel, fr, en };
  };
  assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')),
    { schema: 1, entries: newestFirst.map(version => published(version, 'test', 'desktop-test')) });

  fs.rmSync(output);
  write(dir, entry('3.1.9'), '3.1.11');
  refuse(dir, /3\.1\.11\.json is invalid/, 'feed', output);
  fs.rmSync(path.join(dir, '3.1.11.json'));
  write(dir, entry('3.1.9'), 'draft');
  refuse(dir, /Invalid version: draft/, 'feed', output);
  assert.equal(fs.existsSync(output), false);
});

test('feed gives older applications the channel they expect', t => {
  const dir = tempDir(t);
  const output = path.join(tempDir(t), 'changelog.json');
  const channels = [
    [['desktop'], 'stable'], [['web'], 'stable'], [['desktop', 'desktop-test'], 'stable'],
    [['mobile', 'web'], 'stable'], [['desktop-test'], 'test'], [['mobile'], 'test'],
    [['desktop-test', 'mobile'], 'test'],
  ];
  channels.forEach(([targets], patch) => write(dir, entry(`3.1.${patch}`, ...targets)));
  accept(dir, 'feed', output);
  const text = fs.readFileSync(output, 'utf8');
  const { entries } = JSON.parse(text);
  assert.deepEqual(entries.reverse().map(e => [e.targets, e.channel]), channels);
  assert.match(text, /^\{"schema":1,"entries":\[\{"version":"[^"]+","date":"[^"]+","targets":\[[^\]]+\],"channel":"[a-z]+","fr":/);
});

test('feed keeps every entry but only the 30 latest published to ActoGraph Test alone', t => {
  const dir = tempDir(t);
  const output = path.join(tempDir(t), 'changelog.json');
  const everyone = { '3.2.0': ['desktop', 'web'], '3.1.20': ['desktop', 'desktop-test'], '3.0.1': ['mobile'] };
  for (const [version, targets] of Object.entries(everyone)) write(dir, entry(version, ...targets));
  const tests = Array.from({ length: 36 }, (_, patch) => `3.1.${patch}`).filter(v => v !== '3.1.20');
  for (const version of tests) write(dir, entry(version));
  assert.equal(tests.length, 35);
  accept(dir, 'feed', output);
  const text = fs.readFileSync(output, 'utf8');
  const feed = JSON.parse(text);
  // 3.1.0 to 3.1.4 are the five oldest test entries.
  const latest = Array.from({ length: 31 }, (_, i) => `3.1.${35 - i}`);
  assert.deepEqual(feed.entries.map(e => e.version), ['3.2.0', ...latest, '3.0.1']);
  assert.equal(text, JSON.stringify(feed) + '\n');
});

test('feed fails instead of publishing more than applications can read', t => {
  const dir = tempDir(t);
  const output = path.join(tempDir(t), 'changelog.json');
  write(dir, entry('3.1.16'));
  accept(dir, 'feed', output);
  const size = fs.statSync(output).size;
  const feed = max => runWith({ CHANGELOG_DIR: dir, CHANGELOG_FEED_MAX_BYTES: String(max) }, 'feed', output);
  fs.rmSync(output);
  const result = feed(size - 1);
  assert.equal(result.status, 1);
  assert.match(result.stderr, new RegExp(`feed is too large: ${size} bytes, limit ${size - 1}`));
  assert.equal(fs.existsSync(output), false);
  assert.equal(feed(size).status, 0);

  // The real limit: 150 stable entries of about 3 KB each.
  fs.rmSync(output);
  for (let patch = 0; patch < 150; patch++) {
    const value = entry(`3.2.${patch}`, 'desktop');
    value.fr.details.added = Array(10).fill('a'.repeat(300));
    write(dir, value);
  }
  refuse(dir, /feed is too large: \d+ bytes, limit 409600/, 'feed', output);
  assert.equal(fs.existsSync(output), false);
});

test('notes render French then English and escape markup', t => {
  const dir = tempDir(t);
  const value = entry('3.1.16', 'desktop');
  value.fr.details = { fixed: ['Le *graphe* <b> ne se fige plus.'], improved: [], added: ['Un.', 'Deux.'] };
  value.en.details = { improved: ['Faster.'] };
  write(dir, value);
  assert.equal(accept(dir, 'notes', '3.1.16'), `## Titre

- Une phrase.

### Nouveautés

- Un.
- Deux.

### Corrections

- Le \\*graphe\\* \\<b\\> ne se fige plus.

---

## Title

- A sentence.

### Improvements

- Faster.
`);
  refuse(dir, /No changelog/, 'notes', '3.1.17');
});

test('notes neutralise leading list markers, mentions and references', t => {
  const dir = tempDir(t);
  const value = entry('3.1.16', 'desktop');
  const zwsp = '&#8203;';
  const cases = [
    ['+ button on every row', '\\+ button on every row'],
    ['- 5 °C', '\\- 5 °C'],
    ['# Titre', '\\# Titre'],
    ['1. Un', '1\\. Un'],
    ['12) Deux', '12\\) Deux'],
    ['Merci à @nom, voir #123', `Merci à @${zwsp}nom, voir \\#${zwsp}123`],
    ['@nom et (@autre)', `@${zwsp}nom et (@${zwsp}autre)`],
    // Left alone: nothing here is a list, a mention or a reference.
    ['Bouton + et moins - ; 3 axes, 2.5 fois', 'Bouton + et moins - ; 3 axes, 2.5 fois'],
    ['Écrire à aide@exemple.fr', 'Écrire à aide@exemple.fr'],
  ];
  value.fr.title = 'Merci @nom';
  value.fr.details = { added: cases.map(([text]) => text) };
  write(dir, value);
  const lines = accept(dir, 'notes', '3.1.16').split('\n');
  assert.equal(lines[0], `## Merci @${zwsp}nom`);
  const start = lines.indexOf('### Nouveautés') + 2;
  assert.deepEqual(lines.slice(start, start + cases.length), cases.map(([, expected]) => `- ${expected}`));
});

// A throwaway repository with a local remote: publish.sh can really push there.
const sandbox = t => {
  const root = tempDir(t);
  const work = path.join(root, 'work');
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  for (const key of ['CHANGELOG_DIR', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[key];
  for (const who of ['AUTHOR', 'COMMITTER'])
    Object.assign(env, { [`GIT_${who}_NAME`]: 'Test', [`GIT_${who}_EMAIL`]: 'test@example.test' });
  const git = (...args) => execFileSync('git', args, { cwd: work, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  for (const dir of ['scripts', 'changelog', 'front', 'api', 'mobile/src-capacitor'])
    fs.mkdirSync(path.join(work, dir), { recursive: true });
  for (const name of ['publish.sh', 'changelog.sh', 'release-tag.sh'])
    fs.copyFileSync(path.join(__dirname, name), path.join(work, 'scripts', name));
  for (const dir of ['front', 'api', 'mobile', 'mobile/src-capacitor'])
    fs.writeFileSync(path.join(work, dir, 'package.json'), '{"version":"1.0.0"}\n');
  fs.writeFileSync(path.join(work, 'changelog/README.md'), 'Format\n');
  execFileSync('git', ['init', '-q', '--bare', path.join(root, 'remote.git')], { env });
  git('init', '-q');
  git('remote', 'add', 'origin', path.join(root, 'remote.git'));
  const commit = () => { git('add', '.'); git('commit', '-qm', 'Work'); };
  commit();
  git('push', '-qu', 'origin', 'HEAD');
  return {
    git, commit,
    write: value => write(path.join(work, 'changelog'), value),
    publish: (...args) => spawnSync('bash', ['scripts/publish.sh', ...args], { cwd: work, env, encoding: 'utf8' }),
    remoteTags: () => git('ls-remote', '--tags', 'origin').split('\n').filter(Boolean)
      .map(line => line.split('refs/tags/')[1]),
  };
};

test('publish.sh refuses an explicit tag without its committed changelog', t => {
  const box = sandbox(t);
  for (const mode of [[], ['--dry-run'], ['--push']]) {
    const result = box.publish('v1.0.1_desktop-test', ...mode);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /No changelog for version 1\.0\.1/);
  }
  assert.equal(box.publish('test', 'web', '1.0.1').status, 1);
  assert.equal(box.publish('v1.0.1_mobile').status, 0);
  box.write(entry('1.0.1'));
  assert.equal(box.publish('v1.0.1_desktop-test').status, 0);
  assert.equal(box.publish('v1.0.1_desktop').status, 1);
  assert.match(box.publish('v1.0.1_desktop-test', '--push').stderr, /Commit the changelog/);
  assert.deepEqual(box.remoteTags(), []);
  box.commit();
  const result = box.publish('v1.0.1_desktop-test', '--push');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(box.remoteTags(), ['v1.0.1_desktop-test']);
});

test('publish.sh ignores the draft of another version', t => {
  const box = sandbox(t);
  box.write(entry('1.0.1'));
  box.commit();
  box.write(entry('1.0.2'));
  let result = box.publish('v1.0.1_desktop-test', '--push');
  assert.equal(result.status, 0, result.stderr);
  result = box.publish('preprod');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(box.remoteTags().sort(), ['preprod-v1.0.1', 'v1.0.1_desktop-test']);
  assert.match(box.git('status', '--porcelain'), /^\?\? changelog\/1\.0\.2\.json$/);
  assert.match(box.publish('v1.0.2_desktop-test', '--push').stderr,
    /Commit the changelog entry changelog\/1\.0\.2\.json/);
});

test('publish.sh checks the incremented version before changing anything', t => {
  const box = sandbox(t);
  const head = box.git('rev-parse', 'HEAD');
  const untouched = () => {
    assert.equal(box.git('rev-parse', 'HEAD'), head);
    assert.equal(box.git('diff', 'HEAD', '--name-only'), '');
    assert.deepEqual(box.remoteTags(), []);
  };
  for (const args of [['prod'], ['preprod', 'desktop'], ['prod', 'desktop-mobile']]) {
    const result = box.publish(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /No changelog for version 1\.0\.1/);
    untouched();
  }
  box.write(entry('1.0.1'));
  assert.match(box.publish('prod').stderr, /does not list the target "desktop"/);
  assert.match(box.publish('preprod').stderr, /Commit the changelog/);
  untouched();
  box.commit();
  let result = box.publish('preprod');
  assert.equal(result.status, 0, result.stderr);
  // The entry of 1.0.1 exists: a mobile tag of that number must be listed in it too.
  assert.match(box.publish('prod', 'android').stderr, /does not list the target "mobile"/);
  box.write(entry('1.0.1', 'desktop-test', 'mobile'));
  box.commit();
  result = box.publish('prod', 'android');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(box.remoteTags().sort(), ['preprod-v1.0.1', 'prod-v1.0.1-android']);
});
