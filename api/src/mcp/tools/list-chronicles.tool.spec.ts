import { ERAS, McpHarness, startMcpHarness } from '../test/mcp-harness';

describe('list_chronicles', () => {
  let h: McpHarness;
  let first: number;
  let second: number;
  beforeAll(async () => {
    h = await startMcpHarness();
    first = await h.addChronicle('alice', {
      name: 'Marche',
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
      nextCursor: null,
      chronicles: [
        expect.objectContaining({ id: `desk-${second}`, readingCount: 0 }),
        {
          id: `desk-${first}`,
          name: 'Marche',
          type: 'direct',
          mode: 'calendar',
          readingCount: 2,
          firstReadingAt: '2026-12-01T10:00:00.000Z',
          lastReadingAt: '2026-12-01T23:30:00.000Z',
          updatedAt: expect.stringMatching(/Z$/),
        },
      ],
    });
  });

  it('prefixes ids with the door', async () => {
    const result = await call({}, 'web');
    expect(result.source).toBe('web');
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
    expect(await names({ from: '2026-12-02' })).toEqual([]);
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
});
