import {
  exchangeReadingsToReadings,
  parseDelimitedText,
  parseExchangeTable,
  ReadingExchangeDocument,
} from '@actograph/core';
import { Observation } from '../../../core/observations/entities/observation.entity';
import { Export } from '../../../core/observations/services/observation/export';
import { ERAS, McpHarness, startMcpHarness } from '../../test/mcp-harness';
import {
  caller,
  CHRONOMETER,
  CLOCK_CHANGE,
  FORMULA,
  HOSTILE,
  HOSTILE_SEED,
  LARGE,
  TYPICAL,
} from './fixtures';

// Les grandes chroniques d'essai dépassent 5 s sur une machine chargée.
jest.setTimeout(30_000);

describe('export_chronicle', () => {
  let h: McpHarness;
  let run: ReturnType<typeof caller>;
  let application: Export;
  const add = async (seed: typeof TYPICAL) => {
    const id = await h.addChronicle('alice', seed);
    // L'application n'exporte que les protocoles nommés ; tous le sont.
    await h.db.query(
      `UPDATE protocols SET name = 'Grille', description = 'Notes' WHERE "observationId" = ${id}`,
    );
    return id;
  };
  beforeAll(async () => {
    h = await startMcpHarness();
    run = caller(h, 'export_chronicle');
    const observations = {
      findOne: (id: number, { where, relations }: any) =>
        h.db
          .getRepository(Observation)
          .findOne({ where: { ...where, id }, relations }),
    };
    application = new Export(
      observations as any,
      undefined as any,
      undefined as any,
      undefined as any,
    );
  });
  afterAll(() => h?.stop());

  it.each([
    ['typical', TYPICAL],
    ['chronometer', CHRONOMETER],
    ['clock change', CLOCK_CHANGE],
    ['hostile', HOSTILE_SEED],
    ['empty', { name: 'Vide' }],
    [
      'same instant, with and without position',
      {
        ...TYPICAL,
        readings: [
          ...(TYPICAL.readings ?? []).slice(0, 3),
          {
            name: 'Assis',
            dateTime: '2026-12-14T08:00:00Z',
            sortOrder: null as any,
          },
        ],
      },
    ],
  ])('writes the .jchronic of the application: %s', async (_name, seed) => {
    const id = await add(seed);
    const expected = await application.exportObservation(id, h.users.alice);
    const result = await run({ id: `desk-${id}`, format: 'jchronic' });
    const written = JSON.parse(result.content);
    expect(written.exportedAt).toMatch(/Z$/);
    // Identique au caractère près, à l'heure de l'export près.
    expect(result.content).toBe(
      JSON.stringify({ ...expected, exportedAt: written.exportedAt }, null, 2),
    );
    expect(result).toMatchObject({
      delivery: 'inline',
      mimeType: 'application/json',
      bytes: Buffer.byteLength(result.content),
    });
    expect(result.fileName).toMatch(/^[a-z0-9_]+_\d{4}-\d\d-\d\d\.jchronic$/);
  });

  it('leaves the path of the video out, and says so', async () => {
    const id = await add(CHRONOMETER);
    await h.db.query(
      `UPDATE observations SET "videoPath" = '/home/alice/film.mp4' WHERE id = ${id}`,
    );
    const result = await run({ id: `desk-${id}`, format: 'jchronic' });
    expect(result.note).toContain('attach the video again');
    expect(JSON.stringify(result)).not.toContain('film');
  });

  it.each(ERAS)(
    'writes tables that ActoGraph can read again (%s)',
    async (era) => {
      for (const seed of [TYPICAL, CHRONOMETER, HOSTILE_SEED]) {
        const id = `desk-${await add(seed)}`;
        for (const delimiter of [';', ',', '\t']) {
          const { structuredContent } = await h.callTool(
            h.context('alice'),
            'export_chronicle',
            { id, format: 'readings_table', delimiter },
            { era },
          );
          const table = parseDelimitedText(structuredContent.content);
          const document = parseExchangeTable(
            table,
            'readings',
          ) as ReadingExchangeDocument;
          expect(
            exchangeReadingsToReadings(document).map((reading) => [
              reading.type,
              reading.name,
              reading.description,
              reading.dateTime.getTime(),
            ]),
          ).toEqual(
            seed.readings?.map((reading) => [
              reading.type ?? 'data',
              reading.name ?? null,
              reading.description ?? null,
              Date.parse(reading.dateTime),
            ]),
          );
        }
        const { content, fileName } = await run({
          id,
          format: 'protocol_table',
        });
        expect(fileName).toMatch(/_protocol\.csv$/);
        expect(
          parseExchangeTable(parseDelimitedText(content), 'protocol'),
        ).toMatchObject({
          items: (seed.items as any[]).map(({ name, action, children }) => ({
            name,
            action,
            children: children.map((child: any) => ({ name: child.name })),
          })),
        });
      }
    },
  );

  it('writes the statistics as a table', async () => {
    const id = `desk-${await add(TYPICAL)}`;
    const { content, mimeType } = await run({ id, format: 'statistics_table' });
    expect(mimeType).toBe('text/csv');
    const rows = parseDelimitedText(content);
    expect(rows.slice(0, 5)).toEqual([
      [
        'category',
        'observable',
        'kind',
        'duration',
        'duration_ms',
        'percent',
        'count',
      ],
      ['observation', '', 'total', '02:00:00', '7200000', '', ''],
      ['pauses (counted)', '', 'total', '00:15:00', '900000', '', '1'],
      ['Posture', '', 'state', '02:00:00', '7200000', '100', '3'],
      ['Posture', 'Debout', 'state', '00:30:00', '1800000', '25', '1'],
    ]);
    expect(rows[rows.length - 1]).toEqual([
      'Événements',
      'Appel',
      'event',
      '',
      '',
      '',
      '2',
    ]);
  });

  it('marks provisional statistics and protects formulas', async () => {
    const id = `desk-${await add({
      ...HOSTILE_SEED,
      readings: HOSTILE_SEED.readings?.slice(0, 2),
    })}`;
    const { content } = await run({ id, format: 'statistics_table' });
    const rows = parseDelimitedText(content);
    expect(
      rows.every((row) => row[7] === 'status' || row[7] === 'provisional'),
    ).toBe(true);
    expect(rows[3].slice(0, 2)).toEqual([HOSTILE, `'${FORMULA}`]);
  });

  it('refuses what does not fit, and never cuts it', async () => {
    const id = `desk-${await add(LARGE)}`;
    for (const format of ['jchronic', 'readings_table']) {
      expect((await run({ id, format })).error).toMatchObject({
        code: 'TOO_LARGE',
        message: expect.stringContaining('get_readings'),
      });
    }
    expect((await run({ id, format: 'statistics_table' })).content).toContain(
      'Debout',
    );
  });

  it('explains a table the format cannot hold', async () => {
    const id = `desk-${await add({
      ...CHRONOMETER,
      readings: [{ name: 'Debout', dateTime: '1989-02-08T23:59:59.998Z' }],
    })}`;
    expect((await run({ id, format: 'readings_table' })).error.code).toBe(
      'EXPORT_REFUSED',
    );
    expect((await run({ id, format: 'jchronic' })).content).toContain('Debout');
  });

  it('refuses the other door and a deleted chronicle', async () => {
    const id = await add(TYPICAL);
    const format = 'jchronic';
    expect((await run({ id: `web-${id}`, format })).error.code).toBe(
      'WRONG_DOOR',
    );
    await h.db.query(
      `UPDATE observations SET "deletedAt" = CURRENT_TIMESTAMP WHERE id = ${id}`,
    );
    expect((await run({ id: `desk-${id}`, format })).error.code).toBe(
      'NOT_FOUND',
    );
  });
});
