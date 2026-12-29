import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { gzipSync } from 'zlib';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  describeMcpCommand,
  installMcpBridge,
  installMcpRuntime,
  MCP_BRIDGE,
  refreshMcpBridge,
} from '../mcp-launch';

describe('MCP launch command', () => {
  it.each([
    ['Linux folder', '/opt/ActoGraph/actograph', undefined, undefined],
    ['mounted AppImage', '/tmp/.mount_ActoGrX/actograph', '/a/A.AppImage', undefined],
    ['unpacked AppImage', '/tmp/appimage_extracted_14f4/actograph', '/a/A.AppImage', 'extracted'],
    ['macOS application', '/Applications/ActoGraph.app/Contents/MacOS/ActoGraph', undefined, undefined],
    [
      'macOS translocated',
      '/private/var/folders/x/T/AppTranslocation/2C-1/d/ActoGraph.app/Contents/MacOS/ActoGraph',
      undefined,
      'translocated',
    ],
    ['Windows', 'C:\\Program Files\\ActoGraph\\ActoGraph.exe', undefined, undefined],
  ])('%s', (_, execPath, appImage, issue) => {
    expect(describeMcpCommand(execPath, appImage)).toEqual({
      command: appImage ?? execPath,
      ...(issue && { issue }),
    });
  });
});

describe('MCP bridge copy', () => {
  let root: string;
  let source: string;
  let folder: string;
  let target: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'actograph-bridge-'));
    source = path.join(root, 'source.cjs');
    folder = path.join(root, 'userData', 'mcp');
    target = path.join(folder, MCP_BRIDGE);
    fs.writeFileSync(source, 'new');
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const installOld = () => {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(target, 'old');
  };

  it('does nothing at start-up for who never used it', async () => {
    const findSource = jest.fn(() => source);
    await refreshMcpBridge(findSource, folder);
    expect(findSource).not.toHaveBeenCalled();
    expect(fs.existsSync(folder)).toBe(false);
  });

  it('keeps an open reader intact and updates the bridge once the file is free', async () => {
    installOld();
    const rename = jest.spyOn(fs.promises, 'rename');
    const reader = fs.openSync(target, 'r');
    try {
      await refreshMcpBridge(() => source, folder);
      expect(rename).toHaveBeenCalledTimes(1);
      expect(fs.readFileSync(reader, 'utf8')).toBe('old');
      // Windows can refuse a rename while the previous file is still open.
      const visible = fs.readFileSync(target, 'utf8');
      if (process.platform === 'win32') expect(['old', 'new']).toContain(visible);
      else expect(visible).toBe('new');
    } finally {
      fs.closeSync(reader);
    }
    await refreshMcpBridge(() => source, folder);
    expect(fs.readFileSync(target, 'utf8')).toBe('new');
    expect(fs.readdirSync(folder)).toEqual([MCP_BRIDGE]);
  });

  it('leaves an identical copy untouched', async () => {
    await installMcpBridge(source, folder);
    const rename = jest.spyOn(fs.promises, 'rename');
    expect(await installMcpBridge(source, folder)).toBe(target);
    expect(rename).not.toHaveBeenCalled();
  });

  it('keeps the previous copy when the file is in use', async () => {
    installOld();
    jest.spyOn(fs.promises, 'rename').mockRejectedValueOnce(new Error('EPERM'));
    expect(await installMcpBridge(source, folder)).toBe(target);
    expect(fs.readFileSync(target, 'utf8')).toBe('old');
    expect(fs.readdirSync(folder)).toEqual([MCP_BRIDGE]);
  });

  it('reports a first copy that fails', async () => {
    jest.spyOn(fs.promises, 'rename').mockRejectedValueOnce(new Error('EPERM'));
    await expect(installMcpBridge(source, folder)).rejects.toThrow('EPERM');
  });

  // Release CI supplies the actual unpacked Windows resources, for both channels.
  const resources = process.env.ACTOGRAPH_MCP_RESOURCES;
  if (resources) {
    it('runs the shipped bridge independently of Electron', async () => {
      const command = await installMcpRuntime(resources, folder);
      const bridge = await installMcpBridge(path.join(resources, MCP_BRIDGE), folder);
      const reply = execFileSync(command, [bridge], {
        input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n',
        encoding: 'utf8',
        timeout: 10000,
        env: { ...process.env, ACTOGRAPH_MCP_KEY: '', ACTOGRAPH_MCP_ENDPOINT_FILE: '' },
      });
      expect(JSON.parse(reply).result.tools[0].name).toBe('actograph_status');
    }, 30000);
  }

  const pack = (binary: string) => {
    fs.writeFileSync(path.join(root, 'node.exe.gz'), gzipSync(binary));
    fs.writeFileSync(path.join(root, 'node.exe.sha256'), createHash('sha256').update(binary).digest('hex'));
  };

  it('keeps the Windows command outside the installation and updates it with the bridge', async () => {
    pack('node one');
    const command = await installMcpRuntime(root, folder);
    expect(command).toBe(path.join(folder, 'actograph-mcp-node.exe'));
    expect(fs.readFileSync(command, 'utf8')).toBe('node one');
    installOld();
    pack('node two');
    await refreshMcpBridge(() => source, folder, true);
    expect(fs.readFileSync(command, 'utf8')).toBe('node two');
    expect(fs.readFileSync(target, 'utf8')).toBe('new');
    const rename = jest.spyOn(fs.promises, 'rename');
    await refreshMcpBridge(() => source, folder, true);
    expect(rename).not.toHaveBeenCalled();
  });

  it('leaves a running Windows bridge alone and retries the update later', async () => {
    pack('running');
    const command = await installMcpRuntime(root, folder);
    pack('upgrade');
    jest.spyOn(fs.promises, 'rename').mockRejectedValueOnce(Object.assign(new Error(), { code: 'EPERM' }));
    expect(await installMcpRuntime(root, folder)).toBe(command);
    expect(fs.readFileSync(command, 'utf8')).toBe('running');
    expect(fs.readdirSync(folder)).toEqual([path.basename(command)]);
    expect(await installMcpRuntime(root, folder)).toBe(command);
    expect(fs.readFileSync(command, 'utf8')).toBe('upgrade');
  });

  it('never publishes a damaged executable', async () => {
    pack('original');
    fs.writeFileSync(path.join(root, 'node.exe.gz'), gzipSync('corrupt'));
    await expect(installMcpRuntime(root, folder)).rejects.toThrow('Invalid MCP runtime');
    expect(fs.readdirSync(folder)).toEqual([]);
  });
});
