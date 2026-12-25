import { parseDelimitedText } from '@actograph/core';
import { ERAS, McpHarness, startMcpHarness } from '../../test/mcp-harness';
import {
  caller,
  CHRONOMETER,
  CLOCK_CHANGE,
  FORMULA,
  HOSTILE,
  HOSTILE_SEED,
  LARGE,
  LARGE_COUNT,
  TYPICAL,
} from './fixtures';

describe('get_readings', () => {
  let h: McpHarness;
  let get: ReturnType<typeof caller>;
  let typical: string;
  let chrono: string;
  let night: string;
  let large: string;
  beforeAll(async () => {
    h = await startMcpHarness();
    get = caller(h, 'get_readings');
    const add = async (seed: typeof TYPICAL) =>
      `desk-${await h.addChronicle('alice', seed)}`;
    typical = await add(TYPICAL);
    chrono = await add(CHRONOMETER);
    night = await add(CLOCK_CHANGE);
    large = await add(LARGE);
  });
  afterAll(() => h?.stop());
  const names = (result: any) =>
    result.readings.map(({ observable, type }: any) => observable ?? type);

  it.each(ERAS)(
    'lists readings with local time and instant (%s)',
    async (era) => {
      const { structuredContent } = await h.callTool(
        h.context('alice'),
        'get_readings',
        { id: typical },
        { era },
      );
      expect(structuredContent).toMatchObject({
        matching: { rows: 13, dataReadings: 9, markers: 4 },
        returnedRows: 13,
        nextCursor: null,
        timeZone: 'Europe/Paris',
      });
      expect(structuredContent.readings[3]).toEqual({
        id: expect.any(Number),
        type: 'data',
        observable: 'Appel',
        local: '2026-12-14 09:10:00',
        instant: '2026-12-14T08:10:00.000Z',
        description: 'chef',
      });
      expect(structuredContent.readings[12].outside).toBe('after_end');
      expect(
        structuredContent.readings.filter((row: any) => row.outside),
      ).toHaveLength(1);
    },
  );

  it('filters by category, observable, type and period', async () => {
    const id = typical;
    expect(names(await get({ id, category: 'evenements' }))).toEqual([
      'Appel',
      'Appel',
    ]);
    expect(names(await get({ id, observable: ' PENCHE ' }))).toEqual([
      'Penché',
    ]);
    expect(
      names(await get({ id, types: ['pause_start', 'pause_end'] })),
    ).toEqual(['pause_start', 'pause_end']);
    expect(
      names(
        await get({ id, from: '2026-12-14 09:30', to: '2026-12-14T09:45:00' }),
      ),
    ).toEqual(['Assis', 'Alarme active']);
    expect(
      (await get({ id, from: '2026-12-14', to: '2026-12-14' })).matching.rows,
    ).toBe(13);
    expect((await get({ id, from: '2026-12-15' })).matching.rows).toBe(0);
    // Un nom hors protocole reste trouvable.
    expect((await get({ id, observable: '#a revoir' })).matching.rows).toBe(1);
  });

  it('suggests close names and refuses unknown ones', async () => {
    const { error } = await get({ id: typical, observable: 'Assi' });
    expect(error).toMatchObject({
      code: 'UNKNOWN_NAME',
      details: { field: 'observable', suggestions: ['Assis'] },
    });
    expect(
      (await get({ id: typical, category: 'Debout' })).error,
    ).toMatchObject({ code: 'UNKNOWN_NAME' });
  });

  it('uses elapsed times in chronometer mode', async () => {
    const result = await get({ id: chrono, from: '00:01:00', to: '00:02:00' });
    expect(result.readings).toEqual([
      expect.objectContaining({
        observable: 'Assis',
        elapsed: '00:01:30.250',
        elapsedMs: 90_250,
      }),
    ]);
    for (const from of ['90', '1:30', '2026-12-14 09:00']) {
      expect((await get({ id: chrono, from })).error).toMatchObject({
        code: 'INVALID_TIME',
        message: expect.stringContaining('HH:MM:SS'),
      });
    }
  });

  it('crosses midnight and a clock change', async () => {
    const { readings } = await get({ id: night });
    expect(readings.map(({ local }: any) => local)).toEqual([
      '2026-10-24 22:00:00',
      '2026-10-24 22:00:00',
      '2026-10-25 02:30:00',
      '2026-10-25 02:30:00',
      '2026-10-25 06:00:00',
    ]);
    const ambiguous = await get({ id: night, from: '2026-10-25 02:30' });
    expect(ambiguous.error).toMatchObject({
      code: 'AMBIGUOUS_TIME',
      details: {
        suggestions: ['2026-10-25T02:30:00+02:00', '2026-10-25T02:30:00+01:00'],
      },
    });
    const [first, second] = ambiguous.error.details.suggestions;
    expect((await get({ id: night, from: first })).matching.rows).toBe(3);
    expect((await get({ id: night, from: second })).matching.rows).toBe(2);
    expect((await get({ id: night, from: '2026-10-25' })).matching.rows).toBe(
      3,
    );
    expect(
      (await get({ id: night, from: '2026-03-29 02:30' })).error.code,
    ).toBe('NONEXISTENT_TIME');
  });

  it('pages 5,000 readings without loss nor repetition', async () => {
    for (const format of ['json', 'csv']) {
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await get({
          id: large,
          limit: 1000,
          format,
          ...(cursor && { cursor }),
        });
        expect(page.matching.rows).toBe(LARGE_COUNT);
        const ids =
          format === 'csv'
            ? page.csv
                .split('\n')
                .slice(1)
                .map((line: string) => line.split(',')[0])
            : page.readings.map(({ id }: any) => String(id));
        expect(ids).toHaveLength(page.returnedRows);
        if (page.nextCursor) expect(ids.length).toBeGreaterThan(200);
        seen.push(...ids);
        cursor = page.nextCursor;
      } while (cursor);
      expect(new Set(seen).size).toBe(LARGE_COUNT);
      expect(seen).toHaveLength(LARGE_COUNT);
    }
    expect((await get({ id: large })).returnedRows).toBe(200);
  });

  it('refuses a cursor from another chronicle', async () => {
    const { readings } = await get({ id: chrono });
    expect(
      (await get({ id: typical, cursor: String(readings[0].id) })).error.code,
    ).toBe('INVALID_CURSOR');
  });

  it('keeps hostile text inside its field', async () => {
    const id = `desk-${await h.addChronicle('alice', HOSTILE_SEED)}`;
    const json = await get({ id });
    expect(json.name).toBe(HOSTILE);
    expect(json.readings).toHaveLength(3);
    expect(json.readings[1]).toMatchObject({
      observable: FORMULA,
      description: HOSTILE,
    });
    const rows = parseDelimitedText((await get({ id, format: 'csv' })).csv);
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.length === rows[0].length)).toBe(true);
    expect(rows[2][2]).toBe(FORMULA);
    expect(rows[2][5]).toBe(HOSTILE);
  });

  it('cuts only a text that no page could hold, and says so', async () => {
    const id = `desk-${await h.addChronicle('alice', {
      ...TYPICAL,
      readings: [
        { name: 'Debout', dateTime: '2026-12-14T08:00:00Z' },
        {
          name: 'Assis',
          dateTime: '2026-12-14T08:01:00Z',
          description: '"'.repeat(70_000),
        },
      ],
    })}`;
    const first = await get({ id });
    expect(first).toMatchObject({ returnedRows: 1, matching: { rows: 2 } });
    const second = await get({ id, cursor: first.nextCursor });
    expect(second.readings[0].description).toHaveLength(2_000);
    expect(second.truncatedReadings).toEqual([second.readings[0].id]);
    expect(second.nextCursor).toBeNull();
  });

  it('handles an empty chronicle, the other door and a deleted one', async () => {
    const id = await h.addChronicle('alice', { name: 'Vide' });
    expect(await get({ id: `desk-${id}` })).toMatchObject({
      matching: { rows: 0, dataReadings: 0, markers: 0 },
      readings: [],
      nextCursor: null,
    });
    expect((await get({ id: `web-${id}` })).error.code).toBe('WRONG_DOOR');
    await h.db.query(
      `UPDATE observations SET "deletedAt" = CURRENT_TIMESTAMP WHERE id = ${id}`,
    );
    expect((await get({ id: `desk-${id}` })).error.code).toBe('NOT_FOUND');
  });
});
