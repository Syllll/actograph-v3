import { getLocalTimeZone, ObservationModeEnum } from '@actograph/core';
import { ERAS, McpHarness, startMcpHarness } from '../test/mcp-harness';
import { TYPICAL } from './read/fixtures';

describe('list_chronicles', () => {
  let h: McpHarness;
  let first: number;
  let second: number;
  beforeAll(async () => {
    h = await startMcpHarness();
    first = await h.addChronicle('alice', {
      name: 'Marche',
      meta: { timeZone: 'Europe/Paris' },
      readings: [
        { name: 'Assis', dateTime: '2026-12-01T10:00:00Z' },
        { name: 'Debout', dateTime: '2026-12-01T23:30:00Z' },
      ],
    });
    await h.addChronicle('bob', { name: 'Bob' });
    second = await h.addChronicle('alice', { name: 'Course' });
  });
  afterAll(() => h?.stop());

  const call = async (args: Record<string, unknown> = {}, door?: 'web') =>
    (
      await h.callTool(
        h.context('alice', door && { door }),
        'list_chronicles',
        args,
      )
    ).structuredContent;
  const names = async (args: Record<string, unknown>) =>
    (await call(args)).chronicles.map(({ name }: any) => name);

  it.each(ERAS)('returns the chronicles of the caller (%s)', async (era) => {
    const result = await h.callTool(
      h.context('alice'),
      'list_chronicles',
      {},
      { era },
    );
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(result.content[0].text ?? '')).toEqual(
      result.structuredContent,
    );
    expect(result.structuredContent).toEqual({
      source: 'desktop',
      now: expect.stringMatching(/^\d{4}-.*Z$/),
      defaultTimeZone: getLocalTimeZone(),
      nextCursor: null,
      chronicles: [
        expect.objectContaining({
          id: `desk-${second}`,
          dataReadings: 0,
          markers: 0,
          observed: null,
          timeZoneSource: 'computer',
        }),
        {
          id: `desk-${first}`,
          name: 'Marche',
          type: 'direct',
          mode: 'calendar',
          timeZone: 'Europe/Paris',
          timeZoneSource: 'stored',
          dataReadings: 2,
          markers: 0,
          observed: {
            first: {
              local: '2026-12-01 11:00:00',
              instant: '2026-12-01T10:00:00.000Z',
            },
            last: {
              local: '2026-12-02 00:30:00',
              instant: '2026-12-01T23:30:00.000Z',
            },
          },
          updatedAt: expect.stringMatching(/Z$/),
        },
      ],
    });
  });

  it('prefixes ids with the door', async () => {
    const result = await call({}, 'web');
    expect(result.source).toBe('web');
    expect(result.defaultTimeZone).toBeNull();
    expect(result.chronicles.map(({ id }: any) => id)).toEqual([
      `web-${second}`,
      `web-${first}`,
    ]);
  });

  it('continues from its own cursor and refuses the other door', async () => {
    const page = await call({ limit: 1 });
    expect(page.nextCursor).toBe(`desk-${second}`);
    expect(await names({ limit: 1, cursor: page.nextCursor })).toEqual([
      'Marche',
    ]);
    expect((await call({ cursor: `web-${second}` })).error.code).toBe(
      'WRONG_DOOR',
    );
  });

  it('reads a date as the whole day and refuses an impossible one', async () => {
    expect(await names({ from: '2026-12-01', to: '2026-12-01' })).toEqual([
      'Marche',
    ]);
    // 23 h 30 en temps universel, c'est déjà le 2 décembre à Paris.
    expect(await names({ from: '2026-12-02' })).toEqual(['Marche']);
    expect(await names({ from: '2026-12-03' })).toEqual([]);
    expect(await names({ to: '2026-11-30' })).toEqual([]);
    expect(await names({ from: '2026-12-02T00:30:00+01:00' })).toEqual([
      'Marche',
    ]);
    for (const from of [
      '2026-02-31',
      '01/12/2026',
      '2026-12-01T10:00:00',
      '',
    ]) {
      expect((await call({ from })).error).toMatchObject({
        code: 'INVALID_DATE',
        details: { field: 'from' },
      });
    }
  });

  it('reads a date in the zone of each chronicle, page after page', async () => {
    const zones = ['Pacific/Auckland', 'Europe/Paris', 'Pacific/Honolulu'];
    for (const timeZone of [...zones, ...zones]) {
      await h.addChronicle('alice', {
        name: timeZone,
        meta: { timeZone },
        readings: [{ name: 'x', dateTime: '2020-06-10T11:30:00Z' }],
      });
    }
    await h.addChronicle('alice', {
      name: 'Chrono',
      mode: ObservationModeEnum.Chronometer,
      readings: [{ name: 'x', dateTime: '1989-02-09T00:01:30Z' }],
    });
    const on = (day: string, more = {}) => ({ from: day, to: day, ...more });
    expect(await names(on('2020-06-11'))).toEqual([]);
    expect(await names(on('2020-06-10'))).toHaveLength(6);
    expect(await names({ to: '2020-06-09' })).toEqual([]);

    // 13 h 30 en temps universel : déjà le 11 à Auckland, encore le 10 ailleurs.
    await h.db.query(
      `UPDATE readings SET "dateTime" = '2020-06-10 13:30:00.000' WHERE "dateTime" = '2020-06-10 11:30:00.000'`,
    );
    expect(await names(on('2020-06-11'))).toEqual([zones[0], zones[0]]);
    const page = await call(on('2020-06-11', { limit: 1 }));
    expect(page.chronicles).toHaveLength(1);
    const next = await call(
      on('2020-06-11', { limit: 1, cursor: page.nextCursor }),
    );
    expect(next.chronicles).toHaveLength(1);
    expect(next.nextCursor).toBeNull();

    const { chronicles } = await call({ search: 'chrono' });
    expect(chronicles[0]).toMatchObject({
      mode: 'chronometer',
      observed: { first: { elapsed: '00:01:30', elapsedMs: 90_000 } },
    });
    expect(chronicles[0]).not.toHaveProperty('timeZone');
  });

  it('counts readings as every other tool does, markers apart', async () => {
    const id = `desk-${await h.addChronicle('alice', {
      ...TYPICAL,
      name: 'Vocabulaire',
    })}`;
    const counts = { dataReadings: 9, markers: 4 };
    const call = async (tool: string, args: Record<string, unknown>) =>
      (await h.callTool(h.context('alice'), tool, args)).structuredContent;
    const list = await call('list_chronicles', { search: 'Vocabulaire' });
    expect(list.chronicles).toMatchObject([counts]);
    const { readings } = await call('get_chronicle', { id });
    expect(readings).toMatchObject(counts);
    const page = await call('get_readings', { id, limit: 1 });
    expect(page.matching).toEqual({ rows: 13, ...counts });
  });
});
