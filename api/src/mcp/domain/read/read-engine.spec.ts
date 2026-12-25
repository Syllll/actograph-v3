import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import {
  McpHarness,
  startMcpHarness,
  usePostgres,
} from '../../test/mcp-harness';
import { category } from '../../tools/read/fixtures';
import { OwnedChronicles } from '../owned-chronicles';
import { READ_LIMITS } from './limits';
import { ReadEngine } from './read-engine';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { buildReadWorker } = require('../../../../scripts/build-render.js');

jest.setTimeout(120_000);

describe('calculations on long chronicles', () => {
  let h: McpHarness;
  let engine: ReadEngine;
  let folder: string;
  let id: string;
  let small: string;
  const items = [
    category('Posture', 'continuous', ['Debout', 'Assis', 'Penché']),
    category('Lieu', 'continuous', ['Bureau', 'Atelier']),
    category('Événements', 'discrete', ['Appel']),
  ];
  const names = items.flatMap(({ children }) =>
    children.map(({ name }) => name),
  );

  /** Écrite en SQL : une ligne par seconde, deux séances, des pauses. */
  const addLong = async (rows: number) => {
    const number = await h.addChronicle('alice', {
      name: `Longue ${rows}`,
      items,
      meta: { timeZone: 'Europe/Paris' },
    });
    const type = `CASE WHEN g = 1 OR g = ${rows / 2 + 50} THEN 'start'
      WHEN g = ${rows} OR g = ${rows / 2} THEN 'stop'
      WHEN g % 1000 = 500 THEN 'pause_start'
      WHEN g % 1000 = 510 THEN 'pause_end' ELSE 'data' END`;
    const name = `CASE g % ${names.length} ${names
      .map((text, index) => `WHEN ${index} THEN '${text}'`)
      .join(' ')} END`;
    const columns = `readings (type, name, "dateTime", "observationId", "sortOrder")`;
    await h.db.query(
      usePostgres
        ? `INSERT INTO ${columns} SELECT ${type}, ${name},
             TIMESTAMP '2026-01-01' + g * INTERVAL '1 second', ${number}, g
           FROM generate_series(1, ${rows}) g`
        : `WITH RECURSIVE s(g) AS (SELECT 1 UNION ALL SELECT g + 1 FROM s WHERE g < ${rows})
           INSERT INTO ${columns} SELECT ${type}, ${name},
             strftime('%Y-%m-%d %H:%M:%f', '2026-01-01', '+' || g || ' seconds'), ${number}, g
           FROM s`,
    );
    return `desk-${number}`;
  };
  const call = async (tool: string, args: object, door?: 'web') =>
    (
      await h.callTool(
        h.context('alice', door && { door }),
        tool,
        args as Record<string, unknown>,
      )
    ).structuredContent;

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'mcp-read-'));
    await buildReadWorker(folder);
    h = await startMcpHarness();
    engine = h.module.get(ReadEngine);
    id = await addLong(12_000);
    small = await addLong(600);
  });
  beforeEach(() => {
    engine.findFolder = () => folder;
  });
  afterAll(async () => {
    await h?.stop();
    rmSync(folder, { recursive: true, force: true });
  });
  const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
    const log = jest.spyOn(console, 'error').mockImplementation();
    try {
      return await run();
    } finally {
      log.mockRestore();
    }
  };

  it('gives the same answers in the thread as in place', async () => {
    const conditions = [{ observable: 'Bureau' }];
    const calls: Array<[string, object]> = [
      ['get_chronicle', { id }],
      ['get_statistics', { ids: [id, small], kind: 'general' }],
      ['get_statistics', { ids: [id], kind: 'category' }],
      [
        'get_statistics',
        {
          ids: [id],
          kind: 'conditional',
          target: 'Posture',
          conditions,
          to: '2026-01-01 02:00',
        },
      ],
      // Les erreurs traversent aussi, avec leurs détails.
      ['get_statistics', { ids: [id], kind: 'category', categories: ['Post'] }],
      [
        'get_statistics',
        { ids: [id], kind: 'conditional', target: 'Appels', conditions },
      ],
      ['export_chronicle', { id, format: 'statistics_table' }],
      ['export_chronicle', { id, format: 'protocol_table' }],
    ];
    const start = jest.spyOn(engine as any, 'compute');
    const threaded = [];
    for (const [tool, args] of calls) threaded.push(await call(tool, args));
    expect(start.mock.calls.length).toBeGreaterThanOrEqual(calls.length);
    start.mockClear();
    engine.findFolder = () => null;
    const direct = [];
    for (const [tool, args] of calls) direct.push(await call(tool, args));
    expect(start).not.toHaveBeenCalled();
    start.mockRestore();
    const comparable = (answers: any[]) =>
      // `now` est l'heure de l'appel.
      answers.map(({ now, ...answer }) => ({ ...answer, now: typeof now }));
    expect(comparable(threaded)).toEqual(comparable(direct));
    expect(threaded[5].error.code).toBe('UNKNOWN_NAME');
  });

  it('keeps the API available during a calculation', async () => {
    const long = await addLong(40_000);
    // Le premier appel charge le SDK.
    await call('list_chronicles', {});
    for (const [tool, args] of [
      ['get_chronicle', { id: long }],
      ['get_readings', { id: long, limit: 1000 }],
      ['get_statistics', { ids: [long], kind: 'category' }],
      ['export_chronicle', { id: long, format: 'statistics_table' }],
    ] as Array<[string, object]>) {
      const loop = monitorEventLoopDelay({ resolution: 5 });
      loop.enable();
      expect(await call(tool, args)).not.toHaveProperty('error');
      loop.disable();
      // Mesuré à moins de 100 ms ; la marge est pour une machine chargée.
      expect([tool, loop.max / 1e6 < 500]).toEqual([tool, true]);
    }
  });

  it('refuses from a count, without reading the chronicle', async () => {
    const load = jest.spyOn(h.module.get(OwnedChronicles), 'load');
    const { web } = READ_LIMITS;
    const saved = { ...web };
    const webId = id.replace('desk', 'web');
    Object.assign(web, { maxExportRows: 1_000, maxStatisticsRows: 1_000 });
    try {
      for (const [tool, args, code] of [
        [
          'export_chronicle',
          { id: webId, format: 'jchronic' },
          'LIMIT_REACHED',
        ],
        ['get_statistics', { ids: [webId], kind: 'general' }, 'TOO_LARGE'],
        ['render_graph', { id: webId }, 'LIMIT_REACHED'],
      ] as Array<[string, object, string]>) {
        const { error } = await call(tool, args, 'web');
        expect([tool, error.code]).toEqual([tool, code]);
        expect(error.message).toContain('12000');
      }
      // Le protocole ne grandit pas avec les relevés.
      expect(
        await call(
          'export_chronicle',
          { id: webId, format: 'protocol_table' },
          'web',
        ),
      ).toHaveProperty('content');
      load.mockClear();
      await call('get_readings', { id: webId, limit: 1 }, 'web');
      expect(
        load.mock.calls.every(([, , , options]) => !options?.readings),
      ).toBe(true);
    } finally {
      Object.assign(web, saved);
      load.mockRestore();
    }
  });

  it('runs one calculation at a time, with a short queue', async () => {
    let running = 0;
    let most = 0;
    // Les calculs attendent les deux refus, sans dépendre de la vitesse.
    let refused = 0;
    let release: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const compute = jest
      .spyOn(engine as any, 'compute')
      .mockImplementation(async () => {
        most = Math.max(most, ++running);
        await held;
        running--;
        return { id };
      });
    try {
      const answers = await Promise.all(
        Array.from({ length: 5 }, async () => {
          const answer = await call('get_chronicle', { id });
          if (answer.error && ++refused === 2) release();
          return answer;
        }),
      );
      expect(most).toBe(1);
      const errors = answers.filter(({ error }) => error);
      expect(errors).toHaveLength(2);
      expect(errors[0].error.code).toBe('CALCULATION_BUSY');
    } finally {
      compute.mockRestore();
    }
    expect(await call('get_chronicle', { id })).not.toHaveProperty('error');
  });

  it('stops a calculation that takes too long, and reports a broken thread', async () => {
    const { desktop } = READ_LIMITS;
    const { timeoutMs } = desktop;
    const broken = mkdtempSync(join(tmpdir(), 'mcp-read-'));
    writeFileSync(join(broken, 'read-worker.js'), 'throw new Error("x")');
    try {
      await quiet(async () => {
        desktop.timeoutMs = 1;
        const slow = await call('get_statistics', {
          ids: [id],
          kind: 'general',
        });
        expect(slow.error.code).toBe('CALCULATION_TOO_HEAVY');
        desktop.timeoutMs = timeoutMs;
        engine.findFolder = () => broken;
        const dead = await call('get_statistics', {
          ids: [id],
          kind: 'general',
        });
        expect(dead.error.code).toBe('CALCULATION_UNAVAILABLE');
      });
    } finally {
      desktop.timeoutMs = timeoutMs;
      rmSync(broken, { recursive: true, force: true });
    }
    engine.findFolder = () => folder;
    expect(
      await call('get_statistics', { ids: [id], kind: 'general' }),
    ).not.toHaveProperty('error');
  });
});
