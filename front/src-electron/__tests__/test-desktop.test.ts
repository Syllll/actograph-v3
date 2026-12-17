import fs from 'fs';
import os from 'os';
import path from 'path';
import { getTestChronicleDirectory } from '../test-desktop-paths';

test('Test defaults to its Documents folder and falls back inside its profile', () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'desktop-test-'));
  try {
    const profile = path.join(root, 'ActoGraph Test');
    const documents = path.join(root, 'Documents');
    fs.mkdirSync(profile);
    fs.mkdirSync(documents);
    expect(getTestChronicleDirectory(() => documents, profile, 'ActoGraph Test')).toBe(
      path.join(documents, 'ActoGraph Test')
    );
    expect(getTestChronicleDirectory(() => path.join(root, 'missing'), profile, 'ActoGraph Test')).toBe(
      path.join(profile, 'Chronicles')
    );
    expect(fs.readdirSync(documents)).toEqual(['ActoGraph Test']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Test takes its own lock and rejects update and Cloud IPC with an updater override present', async () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'desktop-test-'));
  const originalEnv = process.env;
  const entry = 'file:///Applications/Actograph/index.html';
  const paths = new Map([['appData', root]]);
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const notifications = new Map<string, () => void>();
  const profile = path.join(root, 'ActoGraph Test');
  const appendSwitch = jest.fn();
  const lock = jest.fn(() => {
    expect(paths.get('userData')).toBe(profile);
    expect(paths.get('sessionData')).toBe(path.join(profile, 'Session'));
    expect(paths.get('logs')).toBe(path.join(profile, 'Logs'));
    return false;
  });
  const autoUpdater = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    forceDevUpdateConfig: true,
    checkForUpdates: jest.fn(),
    downloadUpdate: jest.fn(),
    quitAndInstall: jest.fn(),
  };
  const outbound = jest.spyOn(global, 'fetch');
  const lifecycleEvents = ['exit', 'uncaughtException'] as const;
  const previousListeners = lifecycleEvents.map((event) => process.listeners(event));
  try {
    fs.mkdirSync(profile);
    fs.writeFileSync(
      path.join(profile, 'dev-app-update.yml'),
      'provider: generic\nurl: https://example.invalid\n'
    );
    process.env = {
      ...originalEnv,
      ACTOGRAPH_DESKTOP_CHANNEL: 'test',
      ACTOGRAPH_DESKTOP_PRODUCT_NAME: 'ActoGraph Test',
      ACTOGRAPH_DESKTOP_APP_ID: 'com.symalgo.actograph-v3.test',
      APP_URL: entry,
      QUASAR_PUBLIC_FOLDER: '.',
    };
    jest.doMock('electron', () => ({
      app: {
        commandLine: { appendSwitch },
        getPath: (name: string) => paths.get(name),
        setPath: (name: string, value: string) => paths.set(name, value),
        setAppLogsPath: (value: string) => paths.set('logs', value),
        setName: jest.fn(),
        setAppUserModelId: jest.fn(),
        requestSingleInstanceLock: lock,
        on: (name: string, listener: () => void) => notifications.set(name, listener),
        quit: jest.fn(),
      },
      ipcMain: {
        handle: (name: string, handler: (...args: unknown[]) => unknown) => handlers.set(name, handler),
        on: jest.fn(),
      },
    }));
    jest.doMock('electron-updater', () => ({ autoUpdater }));
    jest.doMock('electron-log', () => ({ transports: { file: {} } }));
    jest.isolateModules(() => require('../electron-main'));

    expect(lock).toHaveBeenCalledTimes(1);
    expect(appendSwitch).toHaveBeenCalledWith('no-proxy-server');
    expect(appendSwitch).toHaveBeenCalledWith('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
    const sender = { senderFrame: { url: entry } };
    for (const command of ['ready-to-check-updates', 'download-update', 'install-update']) {
      await expect(handlers.get(command)?.(sender)).rejects.toThrow('Updates are disabled');
    }
    expect(() => handlers.get('get-update-state')?.(sender)).toThrow('Updates are disabled');
    await expect(handlers.get('cloud-request')?.(sender, {
      url: 'https://actograph.io/api/auth-tokens', method: 'GET',
    })).rejects.toThrow('Cloud is disabled');
    notifications.get('will-quit')?.();

    expect(autoUpdater.autoDownload).toBe(false);
    expect(autoUpdater.autoInstallOnAppQuit).toBe(false);
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    expect(outbound).not.toHaveBeenCalled();
  } finally {
    lifecycleEvents.forEach((event, index) => {
      for (const listener of process.listeners(event)) {
        if (!previousListeners[index].includes(listener)) process.off(event, listener);
      }
    });
    outbound.mockRestore();
    process.env = originalEnv;
    jest.dontMock('electron');
    jest.dontMock('electron-updater');
    jest.dontMock('electron-log');
    fs.rmSync(root, { recursive: true, force: true });
  }
});
