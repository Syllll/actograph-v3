// Exercise a disposable copy against the real, private Linux Test feed.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { _electron: electron } = require('playwright');
const { expect } = require('@playwright/test');
const { startDisplay, createRecordedChronicle, assertChronicleAnalysis, assertBackendClosed } = require('./desktop-test.cjs');

async function main() {
  const [source, second, third] = process.argv.slice(2);
  const manifest = third || second;
  const reader = third ? second : undefined;
  assert(source && manifest, 'Pass initial AppImage, optional legacy reader and target .AppImage.json');
  const target = JSON.parse(await fs.readFile(manifest, 'utf8'));
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'actograph-linux-update-'));
  const executablePath = path.join(root, 'ActoGraph-Test-x86_64.AppImage');
  const env = { PATH: process.env.PATH, LANG: 'C.UTF-8', APPIMAGE_EXTRACT_AND_RUN: '1' };
  const profile = path.join(root, 'XDG_CONFIG_HOME', 'ActoGraph Test');
  const log = path.join(profile, 'Logs/main.log');
  const chronicle = { name: 'Chronique de recette Linux', category: 'Activité de recette', observable: 'Geste de recette' };
  let display;
  let application;
  const launch = () => electron.launch({
    executablePath, cwd: root, env: { ...env, DISPLAY: display.display }, timeout: 35000,
  });
  const imageHash = async () => createHash('sha256').update(await fs.readFile(executablePath)).digest('hex');
  try {
    await fs.copyFile(source, executablePath);
    const before = await imageHash();
    assert.notEqual(before, target.sha256);
    for (const name of ['HOME', 'TMPDIR', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_RUNTIME_DIR']) {
      env[name] = path.join(root, name);
      await fs.mkdir(env[name], { mode: 0o700 });
    }
    const witness = path.join(env.XDG_CONFIG_HOME, 'actograph', 'access.json');
    await fs.mkdir(path.dirname(witness));
    await fs.writeFile(witness, 'stable sentinel');
    display = await startDisplay(env);
    application = await launch();
    const page = await application.firstWindow();
    page.setDefaultTimeout(25000);
    await page.getByRole('button', { name: /Je suis étudiant|I am a student/ }).waitFor();
    await page.getByRole('button', { name: 'FR', exact: true }).click();
    await page.getByRole('button', { name: /Je suis étudiant/ }).click();
    await page.waitForURL(/#\/userspace\/home$/);
    if (!reader) {
      await page.getByText('ActoGraph Test ' + target.version, { exact: false }).first().waitFor();
      await page.getByRole('button', { name: /^(Non|No)$/i }).click();
    }
    await createRecordedChronicle(page, chronicle);
    await assertChronicleAnalysis(page, chronicle);
    console.log('Initial version works without reader credentials, test chronicle recorded.');
    await application.close();
    application = undefined;
    if (reader) await fs.copyFile(reader, path.join(profile, 'update-reader'));
    application = await launch();
    const update = await application.firstWindow();
    update.setDefaultTimeout(25000);
    await update.waitForURL(/#\/userspace\/home$/);
    const connection = await update.evaluate(() => window.api.getBackendConnection());
    await update.getByText('ActoGraph Test ' + target.version, { exact: false }).first().waitFor();
    console.log('Version notice displayed.');
    await update.getByRole('button', { name: /^(Oui|Yes)$/i }).click();
    console.log('Version notice accepted.');
    await update.getByRole('button', { name: /Télécharger la mise à jour|Download update/i }).click();
    await expect.poll(async () => {
      const state = await update.evaluate(() => window.api.invoke('get-update-state'));
      return state.phase;
    }).toMatch(/^(downloading|ready)$/);
    const restart = update.getByRole('button', { name: /Redémarrer et installer|Restart and install/i });
    await restart.waitFor({ timeout: 90000 });
    assert.equal(await imageHash(), before);
    console.log('Update offered on startup and downloaded, image unchanged before confirmation.');
    await restart.click();
    await expect.poll(imageHash, { timeout: 25000 }).toBe(target.sha256);
    await assertBackendClosed(connection);
    await expect.poll(async () => (await fs.readFile(log, 'utf8')).includes('Test channel: up to date'),
      { timeout: 35000 }).toBe(true);
    console.log('Target SHA-256 verified, old API stopped, automatic relaunch verified.');
    application = undefined;
    // End the relaunch on its private display. Reopen normally to check persisted data.
    display.xvfb.kill();
    await new Promise(resolve => setTimeout(resolve, 2000));
    display = await startDisplay(env);
    application = await launch();
    assert.equal(await application.evaluate(({ app }) => app.getVersion()), target.version);
    const restored = await application.firstWindow();
    restored.setDefaultTimeout(25000);
    await restored.waitForURL(/#\/userspace\/home$/);
    await restored.locator('.my-observations').getByText(chronicle.name, { exact: true }).click();
    await assertChronicleAnalysis(restored, chronicle);
    assert.equal(await fs.readFile(witness, 'utf8'), 'stable sentinel');
    console.log('Student session, graph and reading count restored. Stable sentinel unchanged.');
  } catch (error) {
    if (application) {
      for (const window of application.windows()) {
        console.error((await window.locator('body').innerText({timeout:2000}).catch(()=>'')).slice(-800));
      }
    }
    const lines = (await fs.readFile(log, 'utf8').catch(() => '')).split('\n');
    console.error(lines.filter(line => /Test channel|[Uu]pdate|\[error\]/.test(line)).slice(-12).join('\n'));
    throw error;
  } finally {
    if (application?.windows().length) await application.close().catch(() => undefined);
    display?.xvfb.kill();
    await fs.rm(root, { recursive: true, force: true });
  }
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
