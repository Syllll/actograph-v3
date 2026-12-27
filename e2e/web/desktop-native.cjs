// Only run on disposable CI runners. Launch the installed NSIS app or extracted Mac ZIP.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { _electron: electron } = require('playwright');
const { expect } = require('@playwright/test');

async function main() {
  assert(process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted');
  const win = process.platform === 'win32';
  assert(win || process.platform === 'darwin');
  const folder = path.resolve('front/dist/electron/Packaged');
  const destination = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'actograph-install-'));
  const targets = require('../../front/src-electron/test-targets.json');
  const artifact = targets[process.platform + '-' + process.arch];
  const installer = path.join(folder, artifact);
  const meta = JSON.parse(fs.readFileSync(installer + '.json', 'utf8'));
  let executablePath;
  if (win) {
    execFileSync(installer, ['/S', '/D=' + destination], { timeout: 120000 });
    executablePath = path.join(destination, 'ActoGraph Test.exe');
  } else {
    execFileSync('/usr/bin/ditto', ['-x', '-k', installer, destination]);
    const bundle = path.join(destination, 'ActoGraph Test.app');
    const executable = execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleExecutable',
      'raw', '-o', '-', path.join(bundle, 'Contents', 'Info.plist')], {encoding: 'utf8'}).trim();
    executablePath = path.join(bundle, 'Contents', 'MacOS', executable);
  }
  assert(fs.statSync(executablePath).isFile());
  const app = await electron.launch({ executablePath, timeout: 60000 });
  try {
    const page = await app.firstWindow();
    const info = await app.evaluate(({ app }) => ({
      name: app.getName(), version: app.getVersion(), profile: app.getPath('userData'), logs: app.getPath('logs'),
    }));
    assert.equal(info.name, 'ActoGraph Test');
    assert.equal(info.version, meta.version);
    assert.equal(path.basename(info.profile), info.name);
    const notice = page.locator('.desktop-test-notice');
    await expect(notice).toBeVisible({ timeout: 45000 });
    await expect(notice).toContainText(/Version de test|Test version/i);
    await expect(notice).toContainText(meta.version);
    const bounds = await notice.boundingBox();
    assert(bounds && bounds.x === 0 && bounds.y <= 34 && bounds.height >= 30);
    assert.equal(bounds.width, await page.evaluate(() => window.innerWidth));
    await expect(notice).toHaveCSS('background-color', 'rgb(255, 179, 41)');
    await page.getByRole('button', { name: /Je suis étudiant|I am a student/ }).click({ timeout: 45000 });
    await page.waitForURL(/#\/userspace\/home$/, { timeout: 45000 });
    await expect(notice).toBeVisible();
    const log = () => fs.readFileSync(path.join(info.logs, 'main.log'), 'utf8');
    // A pull request has no published feed. Checking must start without credentials.
    await expect.poll(() => log().includes('Checking for updates...'), {timeout: 20000}).toBe(true);
    assert(!log().includes('Test updates unavailable'));
    assert(!fs.existsSync(path.join(info.profile, 'update-reader')));
    console.log(meta.channel, 'installed, banner and automatic check verified on a clean profile');
  } finally {
    await app.close();
  }
  if (win) await updateWhileRunning(installer, executablePath);
}

// Un assistant IA garde un processus d'ActoGraph ouvert après sa fermeture.
// L'installateur doit le fermer : sinon il reste bloqué sur un message d'erreur.
async function updateWhileRunning(installer, executablePath) {
  const bridge = spawn(executablePath, ['-e', 'setInterval(() => {}, 1000)'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore',
  });
  try {
    await once(bridge, 'spawn');
    // Laisse Electron ouvrir ses fichiers : ce sont eux qui bloquaient la mise à jour.
    await new Promise(resolve => setTimeout(resolve, 3000));
    assert.equal(bridge.exitCode, null);
    const closed = once(bridge, 'exit', { signal: AbortSignal.timeout(150000) });
    execFileSync(installer, ['--updated', '/S'], { timeout: 120000 });
    await closed;
    assert(fs.statSync(executablePath).isFile());
  } finally {
    bridge.kill();
  }
  console.log('updated while an ActoGraph process was still running');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
