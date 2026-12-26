import { seedProjects } from '../test/project-isolation';
import { ObservationModeEnum, ReadingTypeEnum } from '@actograph/core';
import { ActivityGraph } from '../../core/observations/entities/activity-graph.entity';
import { Observation } from '../../core/observations/entities/observation.entity';
import { Protocol } from '../../core/observations/entities/protocol.entity';
import { Reading } from '../../core/observations/entities/reading.entity';
import { toUserId } from '../contracts/context';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { BobFixture, SECRET } from '../test/isolation-case';
import { ISOLATION_CASES } from '../test/isolation-cases';
import type { McpHarness, TestUser } from '../test/mcp-harness';
import { MCP_TOOLS } from '../tools';
import { Session, startWebDoor, WebDoorHarness } from './web-harness';

/** Les cas sont écrits avec les identifiants du bureau. */
const forWeb = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value ?? null).replace(/"desk-/g, '"web-'));

/**
 * Les mêmes cas que `test/isolation.spec.ts`, avec un vrai jeton d'Alice
 * obtenu par OAuth : c'est le jeton, et rien d'autre, qui désigne le compte.
 */
describe('account isolation through the web door', () => {
  let s: WebDoorHarness;
  let h: McpHarness;
  let bob: BobFixture;
  const sessions = {} as Record<TestUser, Session>;
  const access = {} as Record<TestUser, string>;

  beforeAll(async () => {
    s = await startWebDoor();
    let siteId = 3000;
    for (const user of ['alice', 'bob'] as const) {
      sessions[user] = await s.signIn(++siteId);
      await s.enable(sessions[user]);
      access[user] = (await s.connect(sessions[user])).access_token;
    }
    const { manager } = s.db;
    const users = {
      alice: toUserId(sessions.alice.userId),
      bob: toUserId(sessions.bob.userId),
    };
    const { epoch } = await manager.findOneByOrFail(McpSettings, {
      userId: users.alice,
    });
    h = {
      db: s.db,
      module: s.module,
      users,
      context: (user, overrides) => ({
        userId: users[user],
        door: 'web',
        clientId: 'test',
        clientName: 'Test',
        epoch,
        access: 'professional',
        canElicit: false,
        ...overrides,
      }),
      enable: async () => epoch,
      async addChronicle(user, { readings = [], items = [], ...seed }) {
        const owner = { id: users[user] };
        const { id } = await manager.save(
          manager.create(Observation, {
            mode: ObservationModeEnum.Calendar,
            ...seed,
            user: owner,
          }),
        );
        const parent = { observation: { id } };
        await manager.save(
          manager.create(Protocol, {
            ...parent,
            user: owner,
            items: JSON.stringify(items),
          }),
        );
        await manager.save(manager.create(ActivityGraph, parent));
        for (const reading of readings) {
          await manager.save(
            manager.create(Reading, {
              type: ReadingTypeEnum.DATA,
              ...reading,
              ...parent,
              dateTime: new Date(reading.dateTime),
            }),
          );
        }
        return id;
      },
      async callTool({ userId }, name, args = {}) {
        const user = userId === users.alice ? 'alice' : 'bob';
        const { result } = await s.json(
          s.mcp(access[user], name, forWeb(args)),
        );
        return result;
      },
      rpc: () => Promise.reject(new Error('Not used here')),
      stop: () => s.stop(),
    };
    await h.addChronicle('alice', { name: 'Alice' });
    const chronicleDbId = await h.addChronicle('bob', {
      name: SECRET,
      description: SECRET,
      items: [{ id: 'bob-item', name: SECRET, children: [] }],
      readings: [{ name: SECRET, dateTime: '2026-12-01T10:00:00Z' }],
    });
    const reading = await manager.findOneByOrFail(Reading, {
      observation: { id: chronicleDbId },
    });
    bob = {
      ...(await seedProjects(h, chronicleDbId)),
      chronicleId: `web-${chronicleDbId}`,
      chronicleDbId,
      readingId: reading.id,
      itemId: 'bob-item',
    };
  }, 30_000);
  afterAll(() => s?.stop());

  const bobData = async () =>
    JSON.stringify([
      await h.db.query('SELECT * FROM projects ORDER BY id'),
      await h.db.query(
        'SELECT * FROM project_members ORDER BY "projectId",position',
      ),
      await Promise.all(
        ['observations', 'protocols', 'activity-graphs', 'readings'].map(
          (table) =>
            s.db.query(
              table === 'observations'
                ? `SELECT * FROM "observations" WHERE id = ${bob.chronicleDbId}`
                : `SELECT * FROM "${table}" WHERE "observationId" = ${bob.chronicleDbId} ORDER BY id`,
            ),
        ),
      ),
    ]);

  it.each(MCP_TOOLS.map(({ name }) => name))(
    '%s never shows nor changes the data of another account',
    async (name) => {
      const { setup, calls, check } = ISOLATION_CASES[name];
      const extra = (await setup?.(h, bob)) ?? {};
      const before = await bobData();
      for (const args of calls(bob, extra)) {
        const result = await h.callTool(h.context('alice'), name, args);
        expect(JSON.stringify(result)).not.toContain(SECRET);
        // Refusé pour la bonne raison, pas parce que l'identifiant est mal lu.
        expect(result.structuredContent?.error?.code).not.toBe('WRONG_DOOR');
        check(result);
      }
      expect(await bobData()).toBe(before);
    },
  );

  it('shows each account its own chronicles, and ignores any claimed identity', async () => {
    const names = async (user: TestUser, headers = {}) => {
      const { result } = await s.json(
        s.rpc(
          access[user],
          'tools/call',
          { name: 'list_chronicles', arguments: {} },
          headers,
        ),
      );
      return result.structuredContent.chronicles.map(
        (row: { name: string }) => row.name,
      );
    };
    const claims = {
      'x-user-id': String(sessions.bob.userId),
      cookie: `token=${sessions.bob.token}`,
    };
    expect(await names('alice', claims)).not.toContain(SECRET);
    expect(await names('bob')).toEqual(expect.arrayContaining([SECRET]));
  });

  it('offers exactly the same tools to everyone', async () => {
    const list = (user: TestUser) =>
      s.json(s.rpc(access[user], 'tools/list')).then(({ result }) => result);
    const alice = await list('alice');
    expect(alice.tools).toHaveLength(MCP_TOOLS.length);
    expect(await list('bob')).toEqual(alice);
  });
});
