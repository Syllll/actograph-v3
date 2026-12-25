import { ObservationModeEnum, ObservationType } from '@actograph/core';
import { Observation } from '../../core/observations/entities/observation.entity';
import { Reading } from '../../core/observations/entities/reading.entity';
import { McpDb } from '../db/mcp-db';
import { McpHarness, startMcpHarness } from '../test/mcp-harness';
import { ListOptions, LoadOptions, OwnedChronicles } from './owned-chronicles';

describe('OwnedChronicles', () => {
  let h: McpHarness;
  let mcp: McpDb;
  let owned: OwnedChronicles;
  beforeEach(async () => {
    h = await startMcpHarness();
    mcp = h.module.get(McpDb);
    owned = h.module.get(OwnedChronicles);
  });
  afterEach(() => h.stop());

  const load = (userId: any, id: number, options?: LoadOptions) =>
    mcp.write([id], (manager) => owned.load(manager, userId, id, options));
  const list = (userId: any, options: Partial<ListOptions> = {}) =>
    mcp.read((manager) =>
      owned.list(manager, userId, { limit: 50, ...options }),
    );
  const names = async (options: Partial<ListOptions> = {}) =>
    (await list(h.users.alice, options)).chronicles.map(({ name }) => name);
  const reading = (dateTime: string, name = 'Assis') => ({ dateTime, name });

  it('loads a whole chronicle, readings in the order of the application', async () => {
    const id = await h.addChronicle('alice', {
      name: 'Marche',
      description: 'd',
      meta: { entryMode: 'manual' },
      items: [{ id: 'c' }],
      readings: [
        { ...reading('2026-12-01T10:00:00.120Z', 'B'), sortOrder: 2 },
        { ...reading('2026-12-01T10:00:00.120Z', 'A'), sortOrder: 1 },
        { ...reading('2026-12-01T09:00:00.000Z', 'first'), sortOrder: 9 },
      ],
    });
    const chronicle = await load(h.users.alice, id, {
      readings: true,
      lock: true,
    });
    expect(chronicle).toMatchObject({
      id,
      name: 'Marche',
      description: 'd',
      type: 'normal',
      chronicleType: 'manual',
      mode: 'calendar',
      meta: { entryMode: 'manual' },
      hasVideo: false,
      deletedAt: null,
      protocol: { items: '[{"id":"c"}]' },
      activityGraph: { name: null },
    });
    expect(chronicle.readings?.map(({ name }) => name)).toEqual([
      'first',
      'A',
      'B',
    ]);
    expect(chronicle.readings?.[1].dateTime).toBe('2026-12-01T10:00:00.120Z');
    expect(await load(h.users.alice, id)).not.toHaveProperty('readings');
  });

  it('keeps the stored mode next to the one it is read as', async () => {
    const id = await h.addChronicle('alice', {
      name: 'Ancienne',
      mode: null as any,
    });
    expect(await load(h.users.alice, id)).toMatchObject({
      mode: 'calendar',
      storedMode: null,
    });
  });

  it('answers the same for a foreign, a built-in and an absent chronicle', async () => {
    const foreign = await h.addChronicle('bob', { name: 'Bob' });
    const example = await h.db.manager.save(
      h.db.manager.create(Observation, {
        name: 'Exemple',
        type: ObservationType.Example,
        exampleKey: 'x',
      }),
    );
    const failures = [];
    for (const id of [foreign, example.id, 4242, 0, -1, NaN]) {
      for (const options of [{}, { lock: true, includeDeleted: true }]) {
        const error = await load(h.users.alice, id, options).catch((e) => e);
        failures.push([error.code, error.message, error.details]);
      }
    }
    expect(failures[0][0]).toBe('NOT_FOUND');
    expect(new Set(failures.map((f) => JSON.stringify(f))).size).toBe(1);
    expect(await list(h.users.alice)).toEqual({
      chronicles: [],
      nextCursor: null,
    });
    expect((await list(h.users.bob)).chronicles).toHaveLength(1);
  });

  it.each([undefined, null, 0, NaN, '1'])(
    'throws before any query for user id %p',
    async (userId) => {
      const id = await h.addChronicle('alice', { name: 'A' });
      const manager = { createQueryBuilder: jest.fn() } as any;
      await expect(owned.load(manager, userId as any, id)).rejects.toThrow(
        'Invalid MCP user id',
      );
      await expect(
        owned.list(manager, userId as any, { limit: 1 }),
      ).rejects.toThrow('Invalid MCP user id');
      expect(manager.createQueryBuilder).not.toHaveBeenCalled();
    },
  );

  it('returns a chronicle from the bin only on request, without its readings', async () => {
    const id = await h.addChronicle('alice', {
      name: 'A',
      readings: [reading('2026-12-01T10:00:00Z')],
    });
    await h.db.manager.softDelete(Reading, { observation: { id } });
    await h.db.manager.softDelete(Observation, id);
    await expect(load(h.users.alice, id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await names()).toEqual([]);
    const deleted = await load(h.users.alice, id, {
      includeDeleted: true,
      lock: true,
      readings: true,
    });
    expect(deleted.deletedAt).toBeInstanceOf(Date);
    expect(deleted.protocol).not.toBeNull();
    expect(deleted.readings).toEqual([]);
    await expect(
      load(h.users.bob, id, { includeDeleted: true }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses to lock outside a transaction', async () => {
    const id = await h.addChronicle('alice', { name: 'A' });
    await expect(
      owned.load(h.db.manager, h.users.alice, id, { lock: true }),
    ).rejects.toThrow('requires a transaction');
  });

  it('summarises chronicles with one aggregate query', async () => {
    await h.addChronicle('alice', { name: 'Vide' });
    const id = await h.addChronicle('alice', {
      name: 'Deux',
      mode: ObservationModeEnum.Chronometer,
      readings: [
        reading('2026-12-02T10:00:00.500Z'),
        reading('2026-12-01T10:00:00Z'),
        reading('2026-12-09T10:00:00Z', 'deleted'),
      ],
    });
    await h.db.manager.softDelete(Reading, { name: 'deleted' });
    const query = jest.spyOn(h.db.logger, 'logQuery');
    const { chronicles } = await list(h.users.alice);
    const aggregates = query.mock.calls.filter(([sql]) =>
      sql.includes('"readings"'),
    );
    query.mockRestore();
    expect(aggregates).toHaveLength(1);
    expect(chronicles).toEqual([
      {
        id,
        name: 'Deux',
        chronicleType: 'chronometer',
        mode: 'chronometer',
        meta: null,
        dataReadings: 2,
        markers: 0,
        firstReadingAt: new Date('2026-12-01T10:00:00Z'),
        lastReadingAt: new Date('2026-12-02T10:00:00.500Z'),
        updatedAt: expect.any(Date),
      },
      expect.objectContaining({
        name: 'Vide',
        dataReadings: 0,
        markers: 0,
        firstReadingAt: null,
        lastReadingAt: null,
      }),
    ]);
  });

  it('searches names without case, accents or wildcards', async () => {
    for (const name of ['Été à  la mer', '100% assis', 'Hiver']) {
      await h.addChronicle('alice', { name });
    }
    expect(await names({ search: 'ETE A LA' })).toEqual(['Été à  la mer']);
    expect(await names({ search: '%' })).toEqual(['100% assis']);
    expect(await names({ search: 'zzz' })).toEqual([]);
    expect(await names({ search: '  ' })).toHaveLength(3);
  });

  it('filters on the observed period, bounds included', async () => {
    await h.addChronicle('alice', { name: 'none' });
    await h.addChronicle('alice', {
      name: 'long',
      readings: [
        reading('2026-12-01T10:00:00Z'),
        reading('2026-12-10T10:00:00Z'),
      ],
    });
    await h.addChronicle('alice', {
      name: 'short',
      readings: [reading('2026-12-05T10:00:00Z')],
    });
    const day = (n: number) => new Date(Date.UTC(2026, 11, n, 10));
    expect(await names({ from: day(6) })).toEqual(['long']);
    expect(await names({ to: day(5) })).toEqual(['short', 'long']);
    expect(await names({ from: day(3), to: day(4) })).toEqual(['long']);
    expect(await names({ from: day(11) })).toEqual([]);
  });

  it('fills a page with the chronicles that "keep" accepts', async () => {
    for (let n = 0; n < 7; n++)
      await h.addChronicle('alice', { name: `n${n}` });
    const keep = ({ name }: { name: string }) => ['n0', 'n3'].includes(name);
    const first = await list(h.users.alice, { limit: 1, keep });
    expect(first.chronicles.map(({ name }) => name)).toEqual(['n3']);
    const cursor = first.nextCursor ?? undefined;
    const second = await list(h.users.alice, { limit: 1, keep, cursor });
    expect(second.chronicles.map(({ name }) => name)).toEqual(['n0']);
    expect(second.nextCursor).toBeNull();
  });

  it('pages through every chronicle once', async () => {
    for (let n = 0; n < 5; n++) {
      await h.addChronicle('alice', { name: `n${n}` });
      await h.addChronicle('bob', { name: `b${n}` });
    }
    const seen: string[] = [];
    let cursor: number | undefined;
    do {
      const page = await list(h.users.alice, { limit: 2, cursor });
      seen.push(...page.chronicles.map(({ name }) => name));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    expect(seen).toEqual(['n4', 'n3', 'n2', 'n1', 'n0']);
  });
});
