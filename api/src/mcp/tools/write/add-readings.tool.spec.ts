import {
  EXCHANGE_CHRONOMETER_ZERO_MS,
  getLocalTimeZone,
  ObservationModeEnum,
  ORIGINAL_READINGS_META_KEY,
  readOriginalReadings,
  ReadingTypeEnum,
} from '@actograph/core';
import { Observation } from '../../../core/observations/entities/observation.entity';
import { Protocol } from '../../../core/observations/entities/protocol.entity';
import { Reading } from '../../../core/observations/entities/reading.entity';
import type { McpContext } from '../../contracts/context';
import {
  ChronicleSeed,
  ERAS,
  McpHarness,
  startMcpHarness,
} from '../../test/mcp-harness';
import { category } from '../read/fixtures';
import {
  caller,
  creation,
  notes,
  problemsOf,
  rowCounts,
  GIVEN,
} from './fixtures';

const { DATA, START, STOP } = ReadingTypeEnum;
const utc = (time: string, day = '2026-12-14') => `${day}T${time}:00Z`;
const local = (time: string, observable = 'Debout', day = '2026-12-14') => ({
  time: `${day} ${time}`,
  observable,
});

/** Faite à la main dans l'application : 9 h à 11 h, heure de Paris. */
const FINISHED: ChronicleSeed = {
  name: 'Poste 3',
  meta: {
    entryMode: 'manual',
    endRequired: true,
    timeZone: 'Europe/Paris',
  },
  items: [
    category('Posture', 'continuous', ['Debout', 'Assis', 'Penché']),
    category('Événements', 'discrete', ['Appel']),
  ],
  readings: [
    { type: START, name: 'Début', dateTime: utc('08:00') },
    { name: 'Debout', dateTime: utc('08:00') },
    { name: 'Assis', dateTime: utc('09:00') },
    { type: STOP, name: 'Fin', dateTime: utc('10:00') },
  ],
};

describe('add_readings', () => {
  let h: McpHarness;
  let alice: McpContext;
  const environment = { ...process.env };
  beforeEach(async () => {
    h = await startMcpHarness();
    alice = h.context('alice', { epoch: await h.enable('alice') });
  });
  afterEach(async () => {
    process.env = { ...environment };
    await h.stop();
  });

  const call = (
    tool: string,
    args: Record<string, unknown>,
    options?: Parameters<ReturnType<typeof caller>>[2],
  ) => caller(h, () => alice)(tool, args, options);
  const seed = (extra: Partial<ChronicleSeed> = {}) =>
    h.addChronicle('alice', { ...FINISHED, ...extra });
  const add = (
    id: number,
    readings: unknown[],
    extra: Record<string, unknown> = {},
    options?: Parameters<ReturnType<typeof caller>>[2],
  ) =>
    call(
      'add_readings',
      { chronicleId: `desk-${id}`, readings, ...extra },
      options,
    );
  /** Tout le contenu, identifiants compris. */
  const state = async (id: number) => {
    const observation = await h.db.manager.findOneByOrFail(Observation, { id });
    const protocol = await h.db.manager.findOneByOrFail(Protocol, {
      observation: { id },
    });
    const readings = await h.db.manager.find(Reading, {
      where: { observation: { id } },
      order: { dateTime: 'ASC', sortOrder: 'ASC', id: 'ASC' },
    });
    return {
      meta: observation.meta,
      items: JSON.parse(protocol.items),
      readings: readings.map(
        ({ id, type, name, description, dateTime, sortOrder }) => ({
          id,
          type,
          name,
          description,
          at: dateTime.toISOString().slice(11, 16),
          sortOrder,
        }),
      ),
    };
  };
  const timeline = async (id: number) =>
    (await state(id)).readings.map(({ at, name }) => `${at} ${name}`);
  const refused = async (
    id: number,
    readings: unknown[],
    extra: Record<string, unknown> = {},
    options?: Parameters<ReturnType<typeof caller>>[2],
  ) => {
    const before = [await rowCounts(h), await state(id)];
    const answer = await add(id, readings, extra, options);
    expect([await rowCounts(h), await state(id)]).toEqual(before);
    return answer;
  };

  it.each(ERAS)('adds cleaned readings to a protocol (%s)', async (era) => {
    const id = await seed();
    const answer = await add(
      id,
      [
        local('09:30', 'penche'),
        local('09:40', 'APPEL'),
        { time: '2026-12-14 09:45', comment: 'Bruit' },
        local('09:50', 'Debout'),
      ],
      {},
      { era },
    );
    expect(answer).toMatchObject({
      status: 'done',
      id: `desk-${id}`,
      name: 'Poste 3',
      timeZone: 'Europe/Paris',
      readings: {
        added: 4,
        comments: 1,
        byObservable: expect.arrayContaining([
          { category: 'Posture', observable: 'Penché', count: 1 },
        ]),
      },
      matchedNames: [
        { sent: 'penche', used: 'Penché', count: 1 },
        { sent: 'APPEL', used: 'Appel', count: 1 },
      ],
      excludedFromAnalysis: { count: 0 },
      warnings: [],
    });
    expect(answer.session).not.toHaveProperty('changed');
    expect(await timeline(id)).toEqual([
      '08:00 Début',
      '08:00 Debout',
      '08:30 Penché',
      '08:40 Appel',
      '08:45 # Bruit',
      '08:50 Debout',
      '09:00 Assis',
      '10:00 Fin',
    ]);
    const chronicle = await call('get_chronicle', { id: `desk-${id}` });
    expect(chronicle.contentHash).toBe(answer.contentHash);
    const { interventions } = await call('history', {});
    expect(interventions[0].summary).toBe('Added 4 readings');
  });

  it('refuses unknown observables with suggestions, then adds them on request', async () => {
    const id = await seed();
    const rows = [
      local('09:10', 'Acroupi'),
      local('09:20', 'Debuot'),
      local('09:30', 'Acroupi'),
    ];
    expect(problemsOf(await refused(id, rows))).toEqual([
      expect.objectContaining({
        code: 'UNKNOWN_OBSERVABLE',
        rows: [0, 2],
        message: expect.stringContaining('"Debout"'),
      }),
      expect.objectContaining({
        field: 'readings[1].observable',
        suggestions: ['Debout'],
      }),
    ]);
    const adding = { onUnknownObservable: 'add' };
    expect(
      problemsOf(await refused(id, rows, adding)).map(({ code }) => code),
    ).toEqual(['CATEGORY_REQUIRED', 'CATEGORY_REQUIRED', 'CATEGORY_REQUIRED']);
    expect(
      problemsOf(
        await refused(id, [{ ...rows[0], category: 'Lieu' }], adding),
      )[0].code,
    ).toBe('UNKNOWN_CATEGORY');

    const before = await state(id);
    const answer = await add(
      id,
      [
        { ...local('09:10', 'Accroupi'), category: 'posture' },
        local('09:20', 'accroupi'),
        { ...local('09:30', 'Magasin'), category: 'Lieu' },
      ],
      {
        ...adding,
        newCategories: [
          { category: 'Lieu', kind: 'state' },
          { category: 'Inutile', kind: 'event' },
        ],
        protocolBasis: GIVEN,
      },
    );
    expect(answer).toMatchObject({
      addedObservables: [
        { category: 'Posture', observable: 'Accroupi' },
        { category: 'Lieu', observable: 'Magasin' },
      ],
      warnings: [expect.stringContaining('"Inutile" was not created')],
    });
    const { items } = await state(id);
    expect(items.slice(0, 2)).toEqual([
      {
        ...before.items[0],
        children: [...before.items[0].children, expect.anything()],
      },
      before.items[1],
    ]);
    expect(items).toHaveLength(3);
    expect(items[2]).toMatchObject({
      name: 'Lieu',
      action: 'continuous',
      children: [{ name: 'Magasin', type: 'observable' }],
    });
    const colors = [items[0].children[3], items[2], items[2].children[0]].map(
      ({ graphPreferences }) => graphPreferences.color,
    );
    expect(new Set(colors).size).toBe(3);

    await call('undo', { chronicleId: `desk-${id}` });
    expect(await state(id)).toEqual(before);
  });

  it('puts a new category in a group, after the others', async () => {
    const id = await seed({
      meta: {
        timeZone: 'Europe/Paris',
        categoryGroups: [{ name: 'Corps', showTitle: false }],
      },
      items: [
        category('Posture', 'continuous', ['Debout', 'Assis', 'Penché'], {
          meta: { group: 'Corps' },
        }),
        category('Événements', 'discrete', ['Appel']),
      ],
    });
    const metaOf = async () => {
      const [{ meta }] = await h.db.query(
        `SELECT meta FROM observations WHERE id = ${id}`,
      );
      return typeof meta === 'string' ? JSON.parse(meta) : meta;
    };
    const [before, metaBefore] = [await state(id), await metaOf()];
    const answer = await add(
      id,
      [{ ...local('09:30', 'Magasin'), category: 'Lieu' }],
      {
        onUnknownObservable: 'add',
        newCategories: [
          { category: 'Lieu', kind: 'state', group: 'Contexte' },
          { category: 'Inutile', kind: 'event', group: 'Vide' },
        ],
        protocolBasis: GIVEN,
      },
    );
    expect(answer.groups).toEqual([
      { name: 'Corps', showTitle: false, categories: ['Posture'] },
      { name: 'Contexte', showTitle: true, categories: ['Lieu'] },
    ]);
    expect((await metaOf()).categoryGroups).toEqual([
      { name: 'Corps', showTitle: false },
      { name: 'Contexte', showTitle: true },
    ]);
    expect((await state(id)).items[2].meta).toEqual({ group: 'Contexte' });
    const { interventions } = await call('history', {});
    expect(interventions[0].summary).toBe(
      'Added 1 reading; put the new category "Lieu" in the group "Contexte"',
    );
    await call('undo', { chronicleId: `desk-${id}` });
    expect(await state(id)).toEqual(before);
    expect(await metaOf()).toEqual(metaBefore);
  });

  it('never adds a name that matches several observables', async () => {
    const id = await seed({
      items: [category('Posture', 'continuous', ['Debout', 'debout'])],
    });
    const rows = [{ ...local('09:10', 'DEBOUT'), category: 'Posture' }];
    for (const onUnknownObservable of ['error', 'add']) {
      const [problem] = problemsOf(
        await refused(id, rows, { onUnknownObservable }),
      );
      expect(problem).toMatchObject({
        code: 'AMBIGUOUS_NAME',
        suggestions: ['Debout', 'debout'],
      });
    }
  });

  describe('session', () => {
    it('moves the start and the end so that every reading counts', async () => {
      const id = await seed();
      const before = await state(id);
      const rows = [
        local('08:15'),
        local('12:00', 'Appel'),
        local('12:00', 'Assis'),
      ];
      const [problem] = problemsOf(
        await refused(id, rows, { outOfBounds: 'error' }),
      );
      expect(problem).toMatchObject({
        code: 'OUTSIDE_SESSION',
        rows: [0, 1, 2],
        message: expect.stringContaining(
          '2026-12-14 09:00:00 to 2026-12-14 11:00:00',
        ),
      });
      const answer = await add(id, rows);
      expect(answer).toMatchObject({
        session: {
          start: { local: '2026-12-14 08:15:00' },
          end: { local: '2026-12-14 12:00:00' },
          changed: [
            {
              bound: 'start',
              from: { local: '2026-12-14 09:00:00' },
              to: { local: '2026-12-14 08:15:00' },
            },
            { bound: 'end', from: { local: '2026-12-14 11:00:00' } },
          ],
        },
        excludedFromAnalysis: { count: 0 },
      });
      const after = await state(id);
      expect(after.readings.map(({ at, name }) => `${at} ${name}`)).toEqual([
        '07:15 Début',
        '07:15 Debout',
        '08:00 Debout',
        '09:00 Assis',
        '11:00 Appel',
        '11:00 Assis',
        '11:00 Fin',
      ]);
      // Les bornes sont déplacées, pas recréées.
      expect(after.readings[0].id).toBe(before.readings[0].id);
      expect(after.readings[6].id).toBe(before.readings[3].id);

      const undone = await call('undo', { chronicleId: `desk-${id}` });
      expect(undone.status).toBe('done');
      expect(await state(id)).toEqual(before);
    });

    it('extends the nearest session when a reading falls between two', async () => {
      const id = await seed({
        readings: [
          ...(FINISHED.readings ?? []),
          { type: START, name: 'Reprise', dateTime: utc('13:00') },
          { name: 'Debout', dateTime: utc('13:00') },
          { type: STOP, name: 'Fin 2', dateTime: utc('14:00') },
        ],
      });
      const answer = await add(id, [
        local('11:10', 'Appel'),
        local('13:45', 'Appel'),
      ]);
      expect(answer.excludedFromAnalysis.count).toBe(0);
      expect(answer.session.changed).toHaveLength(2);
      expect(await timeline(id)).toEqual([
        '08:00 Début',
        '08:00 Debout',
        '09:00 Assis',
        '10:10 Appel',
        '10:10 Fin',
        '12:45 Reprise',
        '12:45 Appel',
        '13:00 Debout',
        '14:00 Fin 2',
      ]);
    });

    it('says when readings that were ignored now count', async () => {
      const id = await seed({
        readings: [
          ...(FINISHED.readings ?? []),
          { name: 'Penché', dateTime: utc('10:30') },
        ],
      });
      const { warnings } = await add(id, [local('12:00', 'Appel')]);
      expect(warnings).toEqual([
        expect.stringContaining('1 existing reading was outside'),
      ]);
    });

    it('refuses to move bounds when that would hide existing readings', async () => {
      const id = await seed({
        readings: [
          { type: STOP, dateTime: utc('07:30') },
          ...(FINISHED.readings ?? []),
        ],
      });
      // Une Fin orpheline précède le Début : reculer celui-ci l'inclurait.
      const { error } = await refused(id, [local('08:00')]);
      expect(error.code).toBe('SESSION_INCONSISTENT');
    });

    it('replaces the automatic start of an empty manual chronicle', async () => {
      const id = await seed({
        readings: [
          { type: START, name: 'Début', dateTime: '2026-12-20T15:00:00Z' },
        ],
      });
      const answer = await add(
        id,
        notes(4).map(({ time }) => ({
          time,
          observable: 'Debout',
        })),
      );
      expect(answer).toMatchObject({
        session: {
          start: { local: '2026-12-14 09:05:00' },
          end: { local: '2026-12-14 09:08:00' },
        },
        excludedFromAnalysis: { count: 0 },
        warnings: [expect.stringContaining('had no end')],
      });
      const { readings } = await state(id);
      expect(readings.map(({ type }) => type)).toEqual([
        START,
        DATA,
        DATA,
        DATA,
        DATA,
        STOP,
      ]);
    });

    it('opens and closes the session of a chronicle without readings', async () => {
      const id = await seed({ readings: [], meta: { entryMode: 'manual' } });
      const answer = await add(id, [local('09:05')], {
        timeZone: 'America/Montreal',
      });
      expect(answer).toMatchObject({
        timeZoneSource: 'stored',
        excludedFromAnalysis: { count: 0 },
      });
      const { readings, meta } = await state(id);
      expect(readings.map(({ type }) => type)).toEqual([START, DATA, STOP]);
      expect(readings[1].at).toBe('14:05');
      expect(meta?.timeZone).toBe(answer.timeZone);
    });

    it('adds no end to a manual chronicle that lacks one', async () => {
      const id = await seed({ readings: FINISHED.readings?.slice(0, 3) });
      const { warnings } = await add(id, [local('12:00', 'Appel')]);
      expect(warnings).toEqual([expect.stringContaining('no end reading')]);
      expect((await state(id)).readings.map(({ type }) => type)).toEqual([
        START,
        DATA,
        DATA,
        DATA,
      ]);
    });

    it('leaves the markers of a live recording left open, and keeps its originals', async () => {
      const id = await seed({
        meta: { timeZone: 'Europe/Paris' },
        readings: FINISHED.readings?.slice(0, 3),
      });
      const before = await state(id);
      const answer = await add(id, [local('12:00', 'Appel')]);
      expect(answer.warnings).toEqual([
        expect.stringContaining('recorded live and never stopped'),
      ]);
      const after = await state(id);
      expect(after.readings.filter(({ type }) => type !== DATA)).toEqual(
        before.readings.filter(({ type }) => type !== DATA),
      );
      expect(readOriginalReadings(after.meta)?.readings).toHaveLength(3);

      // La copie d'origine ne se refait pas.
      const frozen = after.meta?.[ORIGINAL_READINGS_META_KEY];
      await add(id, [local('12:30', 'Appel')]);
      expect((await state(id)).meta?.[ORIGINAL_READINGS_META_KEY]).toEqual(
        frozen,
      );
      await call('undo', { chronicleId: `desk-${id}` });
      await call('undo', { chronicleId: `desk-${id}` });
      expect(await state(id)).toEqual(before);
    });

    it('refuses a chronicle being recorded, even in a dry run', async () => {
      const now = Date.now();
      const id = await seed({
        meta: { timeZone: 'UTC' },
        readings: [
          { type: START, dateTime: new Date(now - 60_000).toISOString() },
          { name: 'Debout', dateTime: new Date(now - 30_000).toISOString() },
        ],
      });
      for (const dryRun of [false, true]) {
        const { error } = await refused(id, [local('09:00')], { dryRun });
        expect(error.code).toBe('RECORDING_IN_PROGRESS');
      }
    });
  });

  it('puts simultaneous readings after those already there, before the end', async () => {
    const id = await seed({
      readings: [
        { type: START, name: 'Début', dateTime: utc('08:00'), sortOrder: 0 },
        { name: 'Debout', dateTime: utc('09:00'), sortOrder: 7 },
        { name: 'Assis', dateTime: utc('10:00'), sortOrder: null as any },
        {
          type: STOP,
          name: 'Fin',
          dateTime: utc('10:00'),
          sortOrder: null as any,
        },
      ],
    });
    const { warnings } = await add(id, [
      local('11:00', 'Appel'),
      local('10:00', 'Appel'),
      local('11:00', 'Assis'),
      local('09:00', 'Penché'),
    ]);
    expect(await timeline(id)).toEqual([
      '08:00 Début',
      '08:00 Penché',
      '09:00 Debout',
      '09:00 Appel',
      '10:00 Assis',
      '10:00 Appel',
      '10:00 Assis',
      '10:00 Fin',
    ]);
    expect(warnings).toEqual([
      expect.stringMatching(/Possible duplicates.*readings\[2\]/),
    ]);
  });

  it('uses the zone of the chronicle, and asks for one when it has none', async () => {
    const id = await seed();
    const [conflict] = problemsOf(
      await refused(id, [local('09:30')], { timeZone: 'Asia/Tokyo' }),
    );
    expect(conflict.code).toBe('TIME_ZONE_CONFLICT');

    const bare = await seed({ meta: { entryMode: 'manual' } });
    const web = { ctx: { ...alice, door: 'web' as const } };
    const args = { chronicleId: `web-${bare}`, readings: [local('09:30')] };
    expect(problemsOf(await call('add_readings', args, web))[0].code).toBe(
      'TIME_ZONE_REQUIRED',
    );
    const sent = await call(
      'add_readings',
      { ...args, timeZone: 'Europe/Paris' },
      web,
    );
    expect(sent).toMatchObject({
      timeZone: 'Europe/Paris',
      timeZoneSource: 'sent',
      timeZoneNote: expect.stringContaining('not stored'),
    });
    // D'autres relevés s'affichaient déjà : leur heure ne doit pas changer.
    expect((await state(bare)).meta).toEqual({ entryMode: 'manual' });
    expect(await timeline(bare)).toContain('08:30 Debout');

    const computer = await add(bare, [local('09:31')]);
    expect(computer).toMatchObject({
      timeZone: getLocalTimeZone(),
      timeZoneSource: 'computer',
    });
  });

  it('reads elapsed times in a chronometer chronicle', async () => {
    const at = (ms: number) =>
      new Date(EXCHANGE_CHRONOMETER_ZERO_MS + ms).toISOString();
    const id = await seed({
      mode: ObservationModeEnum.Chronometer,
      readings: [
        { type: START, dateTime: at(0) },
        { name: 'Debout', dateTime: at(0) },
        { type: STOP, dateTime: at(60_000) },
      ],
    });
    const answer = await add(id, [
      { time: '00:12:30', observable: 'Assis' },
      { time: '45s', observable: 'Appel' },
    ]);
    expect(answer).toMatchObject({
      mode: 'chronometer',
      session: { end: { elapsed: '00:12:30' }, duration: '00:12:30' },
      excludedFromAnalysis: { count: 0 },
    });
  });

  it('applies a retried request once, and a dry run never', async () => {
    const id = await seed();
    const rows = [local('09:30')];
    const requestId = 'retry-00001';
    const dry = await refused(id, rows, { dryRun: true, requestId });
    expect(dry.status).toBe('dry_run');
    const first = await add(id, rows, { requestId });
    expect(first.status).toBe('done');
    const before = await rowCounts(h);
    expect(await add(id, rows, { requestId })).toMatchObject({
      ...first,
      replayed: true,
    });
    expect(await rowCounts(h)).toEqual(before);
    const other = await seed();
    expect((await refused(other, rows, { requestId })).error.code).toBe(
      'REQUEST_ID_REUSED',
    );
  });

  it('adds 5,000 readings quickly, also onto occupied instants', async () => {
    const rows = notes(5_000, '2026-12-14T09:05:00', 7);
    const created = await call(
      'create_chronicle',
      creation({ readings: rows }),
    );
    const start = Date.now();
    const answer = await call('add_readings', {
      chronicleId: created.id,
      readings: rows.map(({ time }) => ({ time, observable: 'Alarme' })),
    });
    const took = Date.now() - start;
    console.info(`add_readings, 5000 readings on 5000: ${took} ms`);
    expect(took).toBeLessThan(10_000);
    expect(answer).toMatchObject({
      readings: { added: 5_000 },
      excludedFromAnalysis: { count: 0 },
    });
    process.env.MCP_MAX_READINGS_PER_CHRONICLE = '10002';
    for (const dryRun of [false, true]) {
      const { error } = await call('add_readings', {
        chronicleId: created.id,
        readings: rows.slice(0, 1),
        dryRun,
      });
      expect(error.code).toBe('TOO_MANY_READINGS');
    }
  });

  it('tells nothing of a chronicle of someone else', async () => {
    const bob = await h.addChronicle('bob', { ...FINISHED, name: 'Bob' });
    const { error } = await refused(bob, [local('09:30')]);
    expect(error.code).toBe('NOT_FOUND');
    expect(JSON.stringify(error)).not.toContain('Bob');
  });

  it('refuses a damaged protocol', async () => {
    const id = await seed();
    await h.db.manager.update(
      Protocol,
      { observation: { id } },
      { items: '{oops' },
    );
    expect((await add(id, [local('09:30')])).error.code).toBe(
      'PROTOCOL_UNREADABLE',
    );
  });
});
