import { createHash, randomUUID } from 'crypto';
import { createReadStream, createWriteStream, promises as fs } from 'fs';
import { pipeline } from 'stream';
import { promisify } from 'util';
import { createGunzip } from 'zlib';
import path from 'path';

export const MCP_BRIDGE = 'actograph-mcp-bridge.cjs';

/**
 * Why the launch command given to AI clients will not last or not work:
 * - `translocated`: macOS runs a downloaded application from a random path
 *   until the user moves it, so the command dies with this session;
 * - `extracted`: an AppImage without FUSE unpacks itself at each launch and
 *   prints the file names on stdout, in the middle of the MCP messages.
 */
export type McpLaunchIssue = 'translocated' | 'extracted';

export function describeMcpCommand(
  execPath: string,
  appImage?: string
): { command: string; issue?: McpLaunchIssue } {
  // The mounted executable of an AppImage changes path at each launch.
  const command = appImage || execPath;
  if (execPath.includes('/AppTranslocation/')) {
    return { command, issue: 'translocated' };
  }
  if (appImage && execPath.includes('/appimage_extracted_')) {
    return { command, issue: 'extracted' };
  }
  return { command };
}

/**
 * AI clients keep the bridge path in their configuration, but the packaged
 * resources move (AppImage mount, updates). They are given a copy in `folder`.
 * A client may start the bridge meanwhile: never expose half a file.
 */
export async function installMcpBridge(
  source: string,
  folder: string
): Promise<string> {
  const target = path.join(folder, MCP_BRIDGE);
  const content = await fs.readFile(source);
  const current = await fs.readFile(target).catch(() => undefined);
  if (current?.equals(content)) return target;
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, content, { mode: 0o600 });
    await fs.rename(temporary, target);
  } catch (error) {
    // Windows refuses while another program holds the file. The previous copy
    // still works; the next start tries again.
    if (!current) throw error;
  } finally {
    await fs.rm(temporary, { force: true });
  }
  return target;
}

const pipe = promisify(pipeline);

async function digest(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/**
 * The assistant owns stdin/stdout. Once NSIS has killed its process, starting
 * another one cannot restore that conversation. Keep both the executable and
 * the script outside the installation, with stable paths across updates.
 */
export async function installMcpRuntime(resources: string, folder: string): Promise<string> {
  const target = path.join(folder, 'actograph-mcp-node.exe');
  const expected = await fs.readFile(path.join(resources, 'node.exe.sha256'), 'utf8');
  const current = await digest(target).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (current === expected) return target;

  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await pipe(
      createReadStream(path.join(resources, 'node.exe.gz')),
      createGunzip(),
      createWriteStream(temporary, { flags: 'wx', mode: 0o700 })
    );
    if (await digest(temporary) !== expected) throw new Error('Invalid MCP runtime');
    try {
      await fs.rename(temporary, target);
    } catch (error) {
      // A running bridge locks its executable on Windows. Retry on next start.
      const code = (error as NodeJS.ErrnoException).code;
      if (!current || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error;
    }
  } finally {
    await fs.rm(temporary, { force: true });
  }
  return target;
}

/** At start-up: only for who already uses it, so that a fixed bridge reaches them. */
export async function refreshMcpBridge(
  findSource: () => string,
  folder: string,
  standalone = false
): Promise<void> {
  const isInstalled = await fs.access(path.join(folder, MCP_BRIDGE)).then(
    () => true,
    () => false
  );
  if (!isInstalled) return;
  const source = findSource();
  await installMcpBridge(source, folder);
  if (standalone) await installMcpRuntime(path.dirname(source), folder);
}
