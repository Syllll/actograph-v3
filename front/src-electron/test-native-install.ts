import { execFile, spawn } from 'child_process';
import { randomBytes } from 'crypto';
import { createReadStream, statSync } from 'fs';
import { createServer } from 'http';
import { win32 } from 'path';
import { promisify } from 'util';
import type { AutoUpdater } from 'electron';

// Pass the path as data, never as part of the PowerShell source.
export async function verifyWindowsInstaller(file: string): Promise<void> {
  const systemRoot = process.env.SystemRoot;
  if (!systemRoot || !win32.isAbsolute(systemRoot)) throw new Error('Missing Windows system directory');
  const powershell = win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = `
    $ErrorActionPreference = 'Stop'
    $signature = Get-AuthenticodeSignature -LiteralPath $env:ACTOGRAPH_TEST_INSTALLER
    if ($signature.Status -ne 'Valid' -or
        $signature.SignerCertificate.GetNameInfo('SimpleName', $false) -ne 'Symalgo Technologies') {
      exit 1
    }
  `;
  await promisify(execFile)(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
    env: { ...process.env, ACTOGRAPH_TEST_INSTALLER: file },
    timeout: 60000,
    windowsHide: true,
  });
}

export function launchWindowsInstaller(file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const installer = spawn(file, ['--updated', '/S', '--force-run'], {
      detached: true, stdio: 'ignore', windowsHide: true,
    });
    installer.once('error', reject);
    installer.once('spawn', () => {
      installer.unref();
      resolve();
    });
  });
}

// Squirrel accepts a feed URL. Serve only the already verified ZIP via loopback.
// Start Squirrel only after explicit install consent. Its ready event follows
// native signature validation and must arrive before stopping the local API.
export function prepareMacInstaller(file: string, updater: AutoUpdater, timeout = 120000): Promise<void> {
  const size = statSync(file).size;
  const feed = '/' + randomBytes(32).toString('hex');
  const zip = '/' + randomBytes(32).toString('hex') + '.zip';
  return new Promise((resolve, reject) => {
    let base: string;
    const server = createServer((req, res) => {
      if (req.method !== 'GET' || req.headers.host !== new URL(base).host) {
        res.writeHead(403).end();
      } else if (req.url === feed) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ url: base + zip }));
      } else if (req.url === zip) {
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': size });
        const stream = createReadStream(file);
        stream.on('error', fail);
        res.on('close', () => stream.destroy());
        stream.pipe(res);
      } else {
        res.writeHead(404).end();
      }
    });
    const timer = setTimeout(() => fail(new Error('Mac update preparation timed out')), timeout);
    function close() {
      clearTimeout(timer);
      updater.removeListener('error', fail);
      updater.removeListener('update-downloaded', ready);
      updater.removeListener('update-not-available', unavailable);
      server.close();
      server.closeAllConnections();
    }
    function ready() { close(); resolve(); }
    function fail(error: Error) { close(); reject(error); }
    function unavailable() { fail(new Error('Mac update unavailable')); }
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') return unavailable();
      base = 'http://127.0.0.1:' + address.port;
      updater.once('error', fail);
      updater.once('update-downloaded', ready);
      updater.once('update-not-available', unavailable);
      try {
        updater.setFeedURL({ url: base + feed, serverType: 'default' });
        updater.checkForUpdates();
      } catch (error) {
        fail(error as Error);
      }
    });
  });
}
