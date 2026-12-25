// Linux integration test for an unpacked ActoGraph Test distribution.
// Run in a private network namespace with only loopback enabled.
// Set ACTOGRAPH_XVFB to an Xvfb executable if it is outside PATH.
// unshare -Urn sh -c 'ip link set lo up && exec node e2e/web/desktop-test.cjs "$1"' actograph-test /path/to/linux-unpacked
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright');
const expect = require('@playwright/test').expect.configure({ timeout: 10000 });
const { convertChronicleType } = require('./helpers.cjs');

async function startDisplay(env) {
  const xvfb = spawn(process.env.ACTOGRAPH_XVFB || 'Xvfb', [
    '-displayfd', '3', '-screen', '0', '1366x850x24', '-nolisten', 'tcp', '-ac',
  ], { env, stdio: ['ignore', 'ignore', 'inherit', 'pipe'] });
  try {
    const [data] = await Promise.race([
      once(xvfb.stdio[3], 'data', { signal: AbortSignal.timeout(10000) }),
      once(xvfb, 'exit').then(() => { throw new Error('Xvfb exited before startup'); }),
    ]);
    const display = String(data).trim();
    assert.match(display, /^\d+$/);
    return { xvfb, display: `:${display}` };
  } catch (error) {
    xvfb.kill();
    throw error;
  }
}

async function assertBackendClosed(connection) {
  const url = `http://127.0.0.1:${connection.port}/security/say-hi`;
  await assert.rejects(() => fetch(url, { signal: AbortSignal.timeout(2000) }));
}

async function createRecordedChronicle(page, chronicle) {
  const drawer = page.locator('.q-drawer');
  const dialog = page.getByRole('dialog');
  const button = (name) => page.getByRole('button', { name, exact: true });

  await drawer.getByText('Nouvelle chronique', { exact: true }).click();
  await dialog.locator('input[type=text]:not([readonly])').first().fill(chronicle.name);
  await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
  // La page Observation s'ouvre d'elle-même juste après la création.
  await expect(page).toHaveURL(/#\/userspace\/observation/);
  await page.getByText('Constituer mon protocole', { exact: true }).click();

  const row = page.locator('.protocol-inline-add input:visible:not([readonly])').first();
  await row.fill(chronicle.category);
  await page.getByText('ponctuelle', { exact: true }).first().click();
  await button('Valider la ligne').click();
  await button('Ajouter un observable').click();
  await row.fill(chronicle.observable);
  await button('Valider la ligne').click();
  await expect(page.getByText(chronicle.observable, { exact: true }).first()).toBeVisible();

  await button("Aller à l'observation").click();
  await convertChronicleType(page, 'chronometer');
  await button('Démarrer').click();
  const [reading] = await Promise.all([
    page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/observations/readings'
      && response.request().method() === 'POST'
      && response.request().postData()?.includes(chronicle.observable)
    ),
    button(chronicle.observable).click(),
  ]);
  expect(reading.ok()).toBe(true);

  await button('Terminer').click();
  await dialog.getByRole('button', { name: 'Terminer', exact: true }).click();
  await expect(page.locator('.readings-observable-input').last()).toHaveValue('Fin de la chronique');
}

async function assertChronicleAnalysis(page, chronicle) {
  const drawer = page.locator('.q-drawer');
  await drawer.getByText('Graphe', { exact: true }).click();
  await expect(page.locator('.student-watermark').first()).toBeVisible();
  await expect(page.locator('canvas:visible').first()).toBeVisible();
  await drawer.getByText('Statistiques', { exact: true }).click();
  await expect(page.locator('.student-stats-notice')).toBeVisible();
  await expect(page.getByText('Statistiques générales', { exact: true })).toBeVisible();
  const categoryRow = page.getByRole('row').filter({
    has: page.getByRole('cell', { name: chronicle.category, exact: true }),
  });
  await expect(categoryRow.getByRole('cell', { name: '1', exact: true })).toBeVisible();
}

async function checkTestNotice(page) {
  const notice = page.locator('.desktop-test-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Version de test');
  const box = await notice.boundingBox();
  assert(box && box.y <= 34 && box.height >= 30 && box.x === 0);
  assert.equal(box.width, await page.evaluate(() => window.innerWidth));
  assert.equal(await notice.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 179, 41)');
}

async function main() {
  assert.equal(process.platform, 'linux');
  const interfaces = Object.entries(os.networkInterfaces());
  assert(interfaces.some(([name, addresses]) =>
    name === 'lo' && addresses.some(({ address }) => address === '127.0.0.1')
  ), 'Enable IPv4 loopback in an isolated network namespace before running');
  assert(interfaces.every(([name]) => name === 'lo'), 'Run with loopback as the sole network interface');

  assert(process.argv[2], 'Pass the unpacked ActoGraph Test directory');
  const packageDirectory = await fs.realpath(process.argv[2]);
  const executablePath = path.join(packageDirectory, 'actograph-test');
  await fs.access(executablePath);
  const resources = path.join(packageDirectory, 'resources');
  const backendEnv = path.join(resources, 'src-electron/extra-resources/api/.env');
  assert.match(await fs.readFile(backendEnv, 'utf8'), /^ACTOGRAPH_DESKTOP_CHANNEL=test$/m);
  await assert.rejects(fs.access(path.join(resources, 'app-update.yml')), { code: 'ENOENT' });

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'actograph-linux-test-'));
  const env = {
    HOME: path.join(root, 'home'),
    LANG: 'C.UTF-8',
    PATH: process.env.PATH,
    TMPDIR: path.join(root, 'tmp'),
    XDG_CONFIG_HOME: path.join(root, 'config'),
    XDG_CACHE_HOME: path.join(root, 'cache'),
    XDG_DATA_HOME: path.join(root, 'data'),
    XDG_RUNTIME_DIR: path.join(root, 'runtime'),
  };
  let application;
  let xvfb;
  try {
    for (const [name, directory] of Object.entries(env)) {
      if (name !== 'LANG' && name !== 'PATH') await fs.mkdir(directory, { mode: 0o700 });
    }

    const documents = path.join(env.HOME, 'Documents');
    const profile = path.join(env.XDG_CONFIG_HOME, 'ActoGraph Test');
    const stableWitnesses = [
      [path.join(env.XDG_CONFIG_HOME, 'actograph', 'access.json'), '{"type":"license","key":"synthetic-pro-key"}\n'],
      [path.join(env.XDG_CONFIG_HOME, 'ActoGraph-v3', 'actograph.sqlite'), 'synthetic stable SQLite sentinel'],
      [path.join(documents, 'Actograph', 'witness.jchronic'), 'synthetic stable chronicle sentinel'],
    ];
    for (const [file, content] of stableWitnesses) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content);
    }
    await fs.writeFile(
      path.join(env.XDG_CONFIG_HOME, 'user-dirs.dirs'),
      'XDG_DOCUMENTS_DIR="$HOME/Documents"\n'
    );

    const display = await startDisplay(env);
    xvfb = display.xvfb;
    const launch = () => electron.launch({
      executablePath,
      cwd: root,
      env: { ...env, DISPLAY: display.display },
      timeout: 20000,
    });

    application = await launch();
    const page = await application.firstWindow();
    page.setDefaultTimeout(15000);
    await page.getByRole('button', { name: /Je suis étudiant|I am a student/ }).waitFor({ timeout: 25000 });
    await page.getByRole('button', { name: 'FR', exact: true }).click();
    await checkTestNotice(page);
    const student = page.getByRole('button', { name: /Je suis étudiant/ });
    assert.equal(await page.getByRole('button', { name: /professionnel|I am a professional/ }).count(), 0);
    const identity = await application.evaluate(({ app }) => ({
      name: app.getName(),
      packaged: app.isPackaged,
      profile: app.getPath('userData'),
      session: app.getPath('sessionData'),
      logs: app.getPath('logs'),
    }));
    assert.deepEqual(identity, {
      name: 'ActoGraph Test',
      packaged: true,
      profile,
      session: path.join(profile, 'Session'),
      logs: path.join(profile, 'Logs'),
    });

    const folder = await page.evaluate(() => window.api.getActographFolder());
    assert.equal(folder, path.join(documents, 'Actograph'));
    const connection = await page.evaluate(() => window.api.getBackendConnection());
    assert(Number.isInteger(connection.port) && connection.port > 0 && connection.port <= 65535);
    assert.match(connection.token, /^[0-9a-f]{64}$/);
    const url = `http://127.0.0.1:${connection.port}/security/say-hi`;
    assert.equal((await fetch(url)).status, 403);
    const health = await fetch(url, { headers: { 'X-Actograph-Token': connection.token } });
    assert.equal(await health.text(), 'hi');

    const probe = 'https://network-probe.invalid/';
    const failure = page.waitForEvent('requestfailed', { predicate: (request) => request.url() === probe });
    await page.evaluate((target) => fetch(target).catch(() => undefined), probe);
    assert.match((await failure).failure().errorText, /ERR_BLOCKED_BY_CLIENT/);

    const forbidden = await page.evaluate(async () => {
      const calls = [
        ['cloud-request', { url: 'https://cloud-probe.invalid/api/status', method: 'GET' }],
        ['ready-to-check-updates'],
        ['download-update'],
        ['install-update'],
        ['get-changelog-feed'],
      ];
      return Promise.all(calls.map(async ([channel, data]) => {
        try {
          await window.api.invoke(channel, data);
          return '';
        } catch (error) {
          return error.message;
        }
      }));
    });
    assert.match(forbidden[0], /Invalid cloud request/);
    for (const error of forbidden.slice(1)) assert.match(error, /Updates are disabled/);

    await student.click();
    await page.waitForURL(/#\/userspace\/home$/, { timeout: 25000 });
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(profile, 'access.json'), 'utf8')), { type: 'student' });
    assert((await fs.stat(path.join(profile, 'actograph.sqlite'))).size > 0);
    assert((await fs.stat(path.join(profile, 'Logs/main.log'))).size > 0);

    const chronicle = {
      name: 'Chronique de recette Linux',
      category: 'Activité de recette',
      observable: 'Geste de recette',
    };
    await checkTestNotice(page);
    await createRecordedChronicle(page, chronicle);
    await checkTestNotice(page);
    await assertChronicleAnalysis(page, chronicle);

    await application.close();
    application = undefined;
    await assertBackendClosed(connection);

    application = await launch();
    const restored = await application.firstWindow();
    restored.setDefaultTimeout(15000);
    await restored.waitForURL(/#\/userspace\/home$/, { timeout: 25000 });
    const reopenedConnection = await restored.evaluate(() => window.api.getBackendConnection());
    assert.notEqual(reopenedConnection.token, connection.token);
    await restored.locator('.my-observations').getByText(chronicle.name, { exact: true }).click();
    const restoredDrawer = restored.locator('.q-drawer');
    await expect(restoredDrawer.getByText(chronicle.name, { exact: true })).toBeVisible();
    await restoredDrawer.getByText('Observation', { exact: true }).click();
    await expect.poll(() =>
      restored.locator('.readings-observable-input').evaluateAll((inputs) => inputs.map((input) => input.value))
    ).toEqual([
      'Début de la chronique',
      chronicle.observable,
      'Fin de la chronique',
    ]);
    await assertChronicleAnalysis(restored, chronicle);
    await checkTestNotice(restored);
    await application.close();
    application = undefined;
    await assertBackendClosed(reopenedConnection);

    for (const [file, content] of stableWitnesses) {
      assert.equal(await fs.readFile(file, 'utf8'), content);
    }
    await assert.rejects(fs.access(path.join(profile, '.access-path-migrated')), { code: 'ENOENT' });
    console.log('ActoGraph Test Linux: accès étudiant, chronique, protocole, relevé, graphe et statistiques vérifiés hors ligne avant et après relance.');
  } catch (error) {
    const log = path.join(env.XDG_CONFIG_HOME, 'ActoGraph Test', 'Logs/main.log');
    const content = await fs.readFile(log, 'utf8').catch(() => '');
    if (content) console.error(content.split('\n').slice(-35).join('\n'));
    throw error;
  } finally {
    await application?.close().catch(() => undefined);
    if (xvfb && xvfb.exitCode === null && xvfb.signalCode === null) {
      const exit = once(xvfb, 'exit');
      xvfb.kill();
      await exit;
    }
    await fs.rm(root, { recursive: true, force: true });
  }
}

module.exports = { startDisplay, createRecordedChronicle, assertChronicleAnalysis, assertBackendClosed };

if (require.main === module) main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
