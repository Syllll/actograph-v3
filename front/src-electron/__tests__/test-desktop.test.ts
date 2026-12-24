import fs from 'fs';
import os from 'os';
import path from 'path';

const entry = 'file:///Applications/Actograph/index.html';
const feed = '{"schema":1,"entries":[]}';

interface Launched {
  root: string;
  sender: { senderFrame: { url: string } };
  handlers: Map<string, (...args: unknown[]) => unknown>;
  lock: jest.Mock;
  appendSwitch: jest.Mock;
  outbound: jest.SpyInstance;
  autoUpdater: Record<string, unknown>;
  quit: () => void;
}

/** Loads the real main process of ActoGraph Test over a fake Electron. */
async function withTestDesktop(
  env: (root: string) => Record<string, string>,
  check: (launched: Launched) => void | Promise<void>
) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'desktop-test-'));
  const originalEnv = process.env;
  const paths = new Map([['appData', root], ['documents', path.join(root, 'Documents')]]);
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
    on: jest.fn(),
  };
  const outbound = jest.spyOn(global, 'fetch').mockResolvedValue(
    { status: 200, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(0) } as Response);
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
      ...env(root),
    };
    jest.doMock('electron', () => ({
      app: {
        isPackaged: true,
        getVersion: () => '3.1.14',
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
    jest.doMock('electron-log', () => ({ transports: { file: {} }, info: jest.fn() }));
    jest.isolateModules(() => require('../electron-main'));

    await check({ root, sender: { senderFrame: { url: entry } }, handlers, lock, appendSwitch, outbound, autoUpdater,
      quit: () => notifications.get('will-quit')?.() });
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
}

test('Test takes its own lock and rejects updates with an updater override present, but reaches the Cloud and the shared chronicle folder', () =>
  withTestDesktop(() => ({}), async ({ root, sender, handlers, lock, appendSwitch, outbound, autoUpdater, quit }) => {
    expect(lock).toHaveBeenCalledTimes(1);
    expect(appendSwitch).toHaveBeenCalledWith('no-proxy-server');
    expect(appendSwitch).toHaveBeenCalledWith('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
    for (const command of ['ready-to-check-updates', 'download-update', 'install-update']) {
      await expect(handlers.get(command)?.(sender)).rejects.toThrow('Updates are disabled');
    }
    for (const command of ['get-update-state', 'get-changelog-feed']) {
      expect(() => handlers.get(command)?.(sender)).toThrow('Updates are disabled');
    }
    await expect(handlers.get('cloud-request')?.(sender, {
      url: 'https://cloud.invalid/api/auth-tokens', method: 'GET',
    })).rejects.toThrow('Invalid cloud request');
    expect(outbound).not.toHaveBeenCalled();
    await expect(handlers.get('cloud-request')?.(sender, {
      url: 'https://actograph.io/api/auth-tokens', method: 'GET',
    })).resolves.toMatchObject({ status: 200 });
    expect(outbound).toHaveBeenCalledTimes(1);
    await expect(handlers.get('get-actograph-folder')?.(sender)).resolves.toBe(
      path.join(root, 'Documents', 'Actograph')
    );
    quit();

    expect(autoUpdater.autoDownload).toBe(false);
    expect(autoUpdater.autoInstallOnAppQuit).toBe(false);
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  }));

test('Test with updates enabled reads the release notes feed through Node, for its own page only', async () => {
  // Same target on every machine: the constructor refuses those without a Test build.
  const machine = Object.getOwnPropertyDescriptors(process);
  Object.defineProperty(process, 'platform', { ...machine.platform, value: 'linux' });
  Object.defineProperty(process, 'arch', { ...machine.arch, value: 'x64' });
  try {
    await withTestDesktop((root) => {
      const image = path.join(root, 'ActoGraph-Test-x86_64.AppImage');
      fs.writeFileSync(image, '');
      return {
        ACTOGRAPH_TEST_UPDATES: '1',
        ACTOGRAPH_TEST_FEED: 'feed-' + 'a'.repeat(64),
        APPIMAGE: image,
      };
    }, async ({ sender, handlers, outbound, quit }) => {
      // Chromium has no network in ActoGraph Test: `net.fetch` is not even mocked here.
      outbound.mockResolvedValueOnce(new Response(feed));
      await expect(handlers.get('get-changelog-feed')?.(sender)).resolves.toBe(feed);
      expect(outbound).toHaveBeenCalledTimes(1);
      expect(() => handlers.get('get-changelog-feed')?.({ senderFrame: { url: 'https://example.invalid/' } }))
        .toThrow('Untrusted IPC sender');
      expect(outbound).toHaveBeenCalledTimes(1);
      quit();
    });
  } finally {
    Object.defineProperty(process, 'platform', machine.platform);
    Object.defineProperty(process, 'arch', machine.arch);
  }
});
