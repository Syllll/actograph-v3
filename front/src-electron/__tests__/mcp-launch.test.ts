import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  describeMcpCommand,
  installMcpBridge,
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

  it('replaces an old copy at start-up, in one step', async () => {
    installOld();
    const reader = fs.openSync(target, 'r');
    await refreshMcpBridge(() => source, folder);
    expect(fs.readFileSync(target, 'utf8')).toBe('new');
    // Who had opened the old file still reads all of it.
    expect(fs.readFileSync(reader, 'utf8')).toBe('old');
    fs.closeSync(reader);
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
});
