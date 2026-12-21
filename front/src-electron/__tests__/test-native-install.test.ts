import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AutoUpdater } from 'electron';
import { execFile, spawn } from 'child_process';
import { prepareMacInstaller, launchWindowsInstaller, verifyWindowsInstaller } from '../test-native-install';

jest.mock('child_process', () => ({ execFile: jest.fn(), spawn: jest.fn() }));

describe('native Mac preparation', () => {
  let directory: string;
  let file: string;
  let native: AutoUpdater;
  let feed: string;
  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-test-update-'));
    file = path.join(directory, 'test.zip');
    fs.writeFileSync(file, 'local zip');
    native = Object.assign(new EventEmitter(), {
      setFeedURL: jest.fn(({ url }) => { feed = url; }),
      checkForUpdates: jest.fn(),
      quitAndInstall: jest.fn(),
    }) as unknown as AutoUpdater;
  });
  afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

  it('exposes only the selected ZIP, waits for Squirrel and closes its loopback feed', async () => {
    let ready = false;
    const pending = prepareMacInstaller(file, native).then(() => { ready = true; });
    await new Promise(resolve => setImmediate(resolve));
    expect(feed).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{64}$/);
    const root = new URL(feed).origin;
    expect((await fetch(root)).status).toBe(404);
    expect((await fetch(feed, { method: 'POST' })).status).toBe(403);
    const { url } = await (await fetch(feed)).json();
    expect(new URL(url).origin).toBe(root);
    expect(await (await fetch(url)).text()).toBe('local zip');
    expect(ready).toBe(false);
    native.emit('update-downloaded');
    await pending;
    await expect(fetch(feed)).rejects.toThrow();
    expect(native.quitAndInstall).not.toHaveBeenCalled();
    expect(native.listenerCount('error')).toBe(0);
  });

  it('rejects native signature failures before shutdown', async () => {
    const pending = prepareMacInstaller(file, native);
    await new Promise(resolve => setImmediate(resolve));
    native.emit('error', new Error('Rejected signature'));
    await expect(pending).rejects.toThrow('Rejected signature');
    expect(native.listenerCount('update-downloaded')).toBe(0);
  });

  it('times out rather than installing an unprepared ZIP', async () => {
    await expect(prepareMacInstaller(file, native, 40)).rejects.toThrow('timed out');
    expect(native.quitAndInstall).not.toHaveBeenCalled();
  });
});

describe('Windows Test installer', () => {
  const prior = process.env.SystemRoot;
  beforeEach(() => { process.env.SystemRoot = 'C:\\Windows'; });
  afterEach(() => {
    if (prior === undefined) delete process.env.SystemRoot;
    else process.env.SystemRoot = prior;
    jest.resetAllMocks();
  });

  it('fails closed on Authenticode errors and treats the path as data', async () => {
    const file = "C:\\User's Files\\Test.exe";
    (execFile as unknown as jest.Mock).mockImplementation((exe, args, options, done) => {
      expect(exe).toMatch(/System32\\WindowsPowerShell/);
      expect(args.join(' ')).not.toContain(file);
      expect(options.env.ACTOGRAPH_TEST_INSTALLER).toBe(file);
      expect(args.join(' ')).toContain('Symalgo Technologies');
      done(new Error('Invalid signature'));
    });
    await expect(verifyWindowsInstaller(file)).rejects.toThrow('Invalid signature');
    expect(spawn).not.toHaveBeenCalled();
  });

  it('starts NSIS with relaunch and catches launch failures', async () => {
    const child = Object.assign(new EventEmitter(), { unref: jest.fn() });
    (spawn as unknown as jest.Mock).mockReturnValue(child);
    const first = launchWindowsInstaller('test.exe');
    child.emit('spawn');
    await first;
    expect(spawn).toHaveBeenCalledWith('test.exe', ['--updated', '/S', '--force-run'],
      expect.objectContaining({ detached: true }));
    expect(child.unref).toHaveBeenCalled();
    const failed = launchWindowsInstaller('test.exe');
    child.emit('error', new Error('Not found'));
    await expect(failed).rejects.toThrow('Not found');
  });
});
