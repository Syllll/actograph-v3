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
const entry = (version, channel = 'test') => ({
  version, date: '2026-12-24', channel,
  fr: { title: 'Titre', summary: ['Une phrase.'], details: { added: ['Un ajout.'] } },
  en: { title: 'Title', summary: ['A sentence.'], details: { added: ['An addition.'] } },
});
const write = (dir, value, name = value.version) =>
  fs.writeFileSync(path.join(dir, `${name}.json`), typeof value === 'string' ? value : JSON.stringify(value));
// Run from another directory on purpose: the script must not depend on it.
const run = (dir, ...args) => spawnSync('bash', [script, ...args], {
  encoding: 'utf8', cwd: os.tmpdir(), env: { ...process.env, CHANGELOG_DIR: dir },
});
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

test('check applies the requested channel', t => {
  const dir = tempDir(t);
  write(dir, entry('3.1.16'));
  write(dir, entry('3.2.0', 'stable'));
  accept(dir, 'check', '3.1.16');
  accept(dir, 'check', '3.1.16', 'test');
  accept(dir, 'check', '3.2.0', 'test');
  accept(dir, 'check', '3.2.0', 'stable');
  refuse(dir, /3\.1\.16\.json is a test entry/, 'check', '3.1.16', 'stable');
  refuse(dir, /Create changelog\/3\.1\.17\.json.*changelog\/README\.md/, 'check', '3.1.17');
  refuse(dir, /Invalid version/, 'check', '../3.1.16');
  refuse(dir, /Invalid version/, 'check', '3.01.16');
  refuse(dir, /Invalid channel/, 'check', '3.1.16', 'prod');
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
    [/channel must be/, e => { e.channel = 'prod'; }],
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
    [/chanel is not a known field/, e => { e.chanel = 'test'; }],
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
    [JSON.stringify(entry('3.1.16')).repeat(2), /one JSON object/],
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
});

test('check-tag requires what each destination needs', t => {
  const dir = tempDir(t);
  write(dir, entry('3.1.16', 'test'));
  write(dir, entry('3.2.0', 'stable'));
  const any = ['v%_desktop-test', 'v%_mobile_desktop-test', 'desktop-v%-test',
    'preprod-v%', 'preprod-v%-desktop', 'preprod-v%-desktop-mobile'];
  const stable = ['v%_desktop', 'v%_web', 'v%_desktop_desktop-test', 'v%_desktop-test_web',
    'prod-v%', 'prod-v%-desktop-mobile', 'web-v%-prod', 'web-v%-test'];
  const none = ['v%_mobile', 'v%_android', 'v%_ios', 'prod-v%-mobile', 'preprod-v%-ios'];
  const check = (tag, version) => ['check-tag', tag.replace('%', version)];
  for (const tag of any) {
    accept(dir, ...check(tag, '3.1.16'));
    accept(dir, ...check(tag, '3.2.0'));
    refuse(dir, /No changelog/, ...check(tag, '3.2.1'));
  }
  for (const tag of stable) {
    accept(dir, ...check(tag, '3.2.0'));
    refuse(dir, /is a test entry/, ...check(tag, '3.1.16'));
    refuse(dir, /No changelog.*\n.*"stable"/, ...check(tag, '3.2.1'));
  }
  for (const tag of none) accept(dir, ...check(tag, '3.2.1'));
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
  assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')),
    { schema: 1, entries: newestFirst.map(version => entry(version)) });

  fs.rmSync(output);
  write(dir, entry('3.1.9'), '3.1.11');
  refuse(dir, /3\.1\.11\.json is invalid/, 'feed', output);
  fs.rmSync(path.join(dir, '3.1.11.json'));
  write(dir, entry('3.1.9'), 'draft');
  refuse(dir, /Invalid version: draft/, 'feed', output);
  assert.equal(fs.existsSync(output), false);
});

test('notes render French then English and escape markup', t => {
  const dir = tempDir(t);
  const value = entry('3.1.16', 'stable');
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
  assert.match(box.publish('prod').stderr, /is a test entry/);
  assert.match(box.publish('preprod').stderr, /Commit the changelog/);
  untouched();
  box.commit();
  let result = box.publish('preprod');
  assert.equal(result.status, 0, result.stderr);
  result = box.publish('prod', 'android');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(box.remoteTags().sort(), ['preprod-v1.0.1', 'prod-v1.0.1-android']);
});
