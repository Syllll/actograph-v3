import { withObservationWriteTransaction } from '../../core/observations/services/observation-write-lock';
import { McpHarness, startMcpHarness, usePostgres } from '../test/mcp-harness';
import { McpDesktopKey } from './entities/mcp-desktop-key.entity';
import { McpSettings } from './entities/mcp-settings.entity';
import { McpDb } from './mcp-db';

describe('McpDb', () => {
  let h: McpHarness;
  let mcp: McpDb;
  beforeEach(async () => {
    h = await startMcpHarness();
    mcp = h.module.get(McpDb);
  });
  afterEach(() => h.stop());

  const key = (hash: string) => ({
    userId: h.users.alice,
    hash,
    epoch: 1,
    createdAt: 1,
    lastUsedAt: null,
  });

  it('rolls back everything when the operation fails', async () => {
    await expect(
      mcp.write([], async (manager) => {
        await manager.insert(McpDesktopKey, key('a'));
        throw new Error('late failure');
      }),
    ).rejects.toThrow('late failure');
    expect(await h.db.manager.count(McpDesktopKey)).toBe(0);
  });

  it('keeps its writes when another transaction of the application rolls back', async () => {
    let release!: () => void;
    const pause = new Promise<void>((resolve) => (release = resolve));
    const other = withObservationWriteTransaction(h.db, [], async () => {
      await pause;
      throw new Error('other failure');
    });
    const write = mcp.write([], (manager) =>
      manager.insert(McpDesktopKey, key('b')),
    );
    release();
    await expect(other).rejects.toThrow('other failure');
    await write;
    expect(await h.db.manager.count(McpDesktopKey)).toBe(1);
  });

  it('never reads uncommitted rows of another transaction', async () => {
    let release!: () => void;
    const pause = new Promise<void>((resolve) => (release = resolve));
    const other = withObservationWriteTransaction(h.db, [], async (manager) => {
      await manager.insert(McpDesktopKey, key('c'));
      await pause;
      throw new Error('other failure');
    });
    const seen = mcp.read((manager) => manager.count(McpDesktopKey));
    release();
    await expect(other).rejects.toThrow('other failure');
    expect(await seen).toBe(0);
  });

  it('refuses a nested call instead of blocking the application', async () => {
    const nested = () => mcp.read(async () => 1);
    await expect(mcp.write([], nested)).rejects.toThrow('cannot be nested');
    await expect(mcp.read(nested)).rejects.toThrow('cannot be nested');
    // La file reste utilisable ensuite.
    expect(await nested()).toBe(1);
  });

  if (usePostgres) {
    it('refuses to write during a read', async () => {
      await expect(
        mcp.read((manager) => manager.insert(McpDesktopKey, key('d'))),
      ).rejects.toThrow('read-only');
    });

    it('makes the switch-off wait for a write already authorised', async () => {
      const epoch = await h.enable('alice');
      const order: string[] = [];
      let release!: () => void;
      const pause = new Promise<void>((resolve) => (release = resolve));
      let entered!: () => void;
      const inside = new Promise<void>((resolve) => (entered = resolve));
      const write = mcp.write([], async (manager) => {
        await mcp.assertEnabled(manager, h.context('alice', { epoch }));
        entered();
        await pause;
        order.push('write');
      });
      await inside;
      const off = h.db.manager
        .update(McpSettings, h.users.alice, { enabled: false })
        .then(() => order.push('off'));
      await new Promise((resolve) => setTimeout(resolve, 100));
      release();
      await Promise.all([write, off]);
      expect(order).toEqual(['write', 'off']);
    });
  }

  describe.each(['read', 'write'] as const)('assertEnabled in %s', (kind) => {
    const check = (epoch: number, user: 'alice' | 'bob' = 'alice') => {
      const action = (manager: any) =>
        mcp.assertEnabled(manager, h.context(user, { epoch }));
      return kind === 'read' ? mcp.read(action) : mcp.write([], action);
    };
    const refused = { code: 'MCP_DISABLED' };

    it('is on before any choice on the web, off on the desktop', async () => {
      await check(0);
      process.env.DEV_ELECTRON = 'true';
      try {
        await expect(check(0)).rejects.toMatchObject(refused);
      } finally {
        delete process.env.DEV_ELECTRON;
      }
    });

    it('requires the switch to be on, with the epoch of the credential', async () => {
      const epoch = await h.enable('alice');
      await check(epoch);
      await expect(check(epoch, 'bob')).rejects.toMatchObject(refused);

      await h.db.manager.update(McpSettings, h.users.alice, {
        enabled: false,
      });
      await expect(check(epoch)).rejects.toMatchObject(refused);

      expect(await h.enable('alice')).toBe(epoch + 1);
      await expect(check(epoch)).rejects.toMatchObject(refused);
    });

    it('never falls back to another account when the user id is missing', async () => {
      const epoch = await h.enable('alice');
      const ctx = h.context('alice', { epoch, userId: undefined });
      await expect(
        mcp.write([], (manager) => mcp.assertEnabled(manager, ctx)),
      ).rejects.toThrow('Invalid MCP user id');
    });
  });
});
