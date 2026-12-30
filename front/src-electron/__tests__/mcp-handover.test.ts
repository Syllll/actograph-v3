import { ChildProcess, execFileSync, spawn } from 'child_process';
import { randomBytes } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { MCP_BRIDGE } from '../mcp-launch';

/**
 * An assistant configured before 3.9.2 starts the bridge with the application
 * executable, which the Windows installer closes at each update. The bridge
 * then hands over to the runtime shipped next to it, which inherits the pipes
 * of the assistant.
 */
const STANDALONE = 'actograph-mcp-node.exe';
const SOURCE = path.resolve(__dirname, '../../../api/src/mcp/desktop/bridge', MCP_BRIDGE);
const onWindows = process.platform === 'win32' ? describe : describe.skip;
const elsewhere = process.platform === 'win32' ? describe.skip : describe;

interface Client {
  child: ChildProcess;
  /** Name of the first tool listed: the bridge answers alone, ActoGraph is closed. */
  firstTool(id: number): Promise<string>;
}

function connect(command: string, bridge: string): Client {
  const child = spawn(command, [bridge], {
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, ACTOGRAPH_MCP_KEY: '', ACTOGRAPH_MCP_ENDPOINT_FILE: '' },
  });
  const waiting = new Map<number, (tool: string) => void>();
  let pending = '';
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines.filter((text) => text.trim())) {
      const { id, result } = JSON.parse(line);
      waiting.get(id)?.(result?.tools?.[0]?.name);
    }
  });
  return {
    child,
    firstTool: (id) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`No answer to request ${id}`)), 15000);
        waiting.set(id, (tool) => {
          clearTimeout(timer);
          resolve(tool);
        });
        child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list' }) + '\n');
      }),
  };
}

const once = (child: ChildProcess, event: 'exit' | 'close') =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No "${event}" from the bridge`)), 15000);
    child.once(event, () => {
      clearTimeout(timer);
      resolve();
    });
  });

describe('MCP bridge hand-over', () => {
  let root: string;
  let bridge: string;
  let runtime: string;
  let client: Client | undefined;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'actograph-handover-'));
    const folder = path.join(root, 'userData', 'mcp');
    fs.mkdirSync(folder, { recursive: true });
    bridge = path.join(folder, MCP_BRIDGE);
    runtime = path.join(folder, STANDALONE);
    fs.copyFileSync(SOURCE, bridge);
  });
  afterEach(() => {
    client?.child.stdin?.end();
    client?.child.kill();
    client = undefined;
    for (const pid of running(runtime)) {
      execFileSync('taskkill', ['/F', '/PID', String(pid)], { stdio: 'ignore' });
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  });

  /** Processes started from this very file: never another bridge of this computer. */
  function running(executable: string): number[] {
    if (process.platform !== 'win32') return [];
    const found = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        '(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:WANTED }).ProcessId',
      ],
      { encoding: 'utf8', env: { ...process.env, WANTED: executable } }
    );
    return found.split(/\s+/).filter(Boolean).map(Number);
  }

  async function gone(executable: string): Promise<boolean> {
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!running(executable).length) return true;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return false;
  }

  onWindows('on Windows', () => {
    let launcher: string;
    let image: string;

    beforeEach(() => {
      // Stands for ActoGraph-v3.exe: a name of its own, closed by name below.
      image = `ActoGraph-handover-${randomBytes(4).toString('hex')}.exe`;
      launcher = path.join(root, 'app', image);
      fs.mkdirSync(path.dirname(launcher));
      fs.copyFileSync(process.execPath, launcher);
    });

    it('keeps the assistant connected when the installer closes the application executable', async () => {
      fs.copyFileSync(process.execPath, runtime);
      client = connect(launcher, bridge);
      expect(await client.firstTool(1)).toBe('actograph_status');
      expect(running(runtime)).toHaveLength(1);

      let closed = false;
      client.child.once('close', () => (closed = true));
      const exited = once(client.child, 'exit');
      // As front/build/installer.nsh does: by image name, without the process tree.
      execFileSync('taskkill', ['/F', '/IM', image], { stdio: 'ignore' });
      await exited;
      expect(running(launcher)).toEqual([]);

      // The official MCP client library ends a session when the pipes close, not
      // when the process it started exits.
      expect(await client.firstTool(2)).toBe('actograph_status');
      expect(closed).toBe(false);

      const closing = once(client.child, 'close');
      client.child.stdin?.end();
      await closing;
      expect(await gone(runtime)).toBe(true);
    }, 90000);

    it('stops with the assistant when nothing closed the application executable', async () => {
      fs.copyFileSync(process.execPath, runtime);
      client = connect(launcher, bridge);
      expect(await client.firstTool(1)).toBe('actograph_status');
      const closing = once(client.child, 'close');
      client.child.stdin?.end();
      await closing;
      expect(await gone(runtime)).toBe(true);
      expect(running(launcher)).toEqual([]);
    }, 90000);

    it('answers from the application executable when the runtime cannot start', async () => {
      fs.writeFileSync(runtime, 'not a program');
      client = connect(launcher, bridge);
      expect(await client.firstTool(1)).toBe('actograph_status');
      expect(running(launcher)).toHaveLength(1);
    }, 90000);

    it('answers from the application executable when no runtime was installed', async () => {
      client = connect(launcher, bridge);
      expect(await client.firstTool(1)).toBe('actograph_status');
      expect(running(launcher)).toHaveLength(1);
    }, 90000);
  });

  elsewhere('on macOS and Linux', () => {
    it('never hands over, whatever lies next to the bridge', async () => {
      fs.writeFileSync(runtime, 'not a program');
      client = connect(process.execPath, bridge);
      expect(await client.firstTool(1)).toBe('actograph_status');
    }, 30000);
  });
});
