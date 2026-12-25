import {
  buildChronicleCreation,
  EXCHANGE_CHRONOMETER_ZERO_MS,
  getLocalTimeZone,
  getNewCategoryDefaults,
  getNewItemColor,
  isRequiredEndMissing,
  ObservationModeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  resolveChronicleType,
  validateObservationData,
  validateProtocolStructure,
  type ChronicleTypeId,
  type IReading,
} from '@actograph/core';
import { ActivityGraph } from '../../../core/observations/entities/activity-graph.entity';
import { Observation } from '../../../core/observations/entities/observation.entity';
import { Protocol } from '../../../core/observations/entities/protocol.entity';
import { Reading } from '../../../core/observations/entities/reading.entity';
import { ActivityGraphRepository } from '../../../core/observations/repositories/activity-graph.repository';
import { ObservationRepository } from '../../../core/observations/repositories/obsavation.repository';
import { ProtocolRepository } from '../../../core/observations/repositories/protocol.repository';
import { ReadingRepository } from '../../../core/observations/repositories/reading.repository';
import { ActivityGraphService } from '../../../core/observations/services/activity-graph.service';
import { ObservationService } from '../../../core/observations/services/observation/index.service';
import { ProtocolService } from '../../../core/observations/services/protocol/index.service';
import { ReadingService } from '../../../core/observations/services/reading.service';
import type { McpContext } from '../../contracts/context';
import { guideText } from '../../domain/guide';
import { ERAS, McpHarness, startMcpHarness } from '../../test/mcp-harness';
import {
  caller,
  creation,
  EVENTS,
  notes,
  POSTURE,
  problemsOf,
  PROTOCOL,
  rowCounts,
} from './fixtures';

describe('create_chronicle', () => {
  let h: McpHarness;
  let alice: McpContext;
  const environment = { ...process.env };
  beforeEach(async () => {
    process.env.WEB_MAX_OBSERVATIONS_PER_USER = '1000';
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
  const create = (extra?: Record<string, unknown>) =>
    call('create_chronicle', creation(extra));
  const done = async (extra?: Record<string, unknown>) => {
    const answer = await create(extra);
    if (answer.status !== 'done') throw new Error(JSON.stringify(answer));
    return answer;
  };
  const stored = async (id: string) => {
    const observation = await h.db.manager.findOneOrFail(Observation, {
      where: { id: Number(id.split('-')[1]) },
      relations: ['protocol', 'activityGraph', 'user', 'protocol.user'],
    });
    const readings = await h.db.manager.find(Reading, {
      where: { observation: { id: observation.id } },
      order: { dateTime: 'ASC', sortOrder: 'ASC' },
    });
    return {
      observation,
      readings,
      items: JSON.parse(observation.protocol?.items ?? 'null'),
    };
  };
  /** Durée d'un observable, en minutes, d'après `get_statistics`. */
  const minutesOf = async (id: string) => {
    const { columns, rows } = await call('get_statistics', {
      ids: [id],
      kind: 'category',
    });
    return (name: string) => {
      const row = rows.find(
        (values: any[]) => values[columns.indexOf('observable')] === name,
      );
      return row[columns.indexOf('durationMs')] / 60_000;
    };
  };
  /** Refusé, et aucune ligne écrite dans aucune table. */
  const refused = async (
    extra: Record<string, unknown>,
    options?: Parameters<ReturnType<typeof caller>>[2],
  ) => {
    const before = await rowCounts(h);
    const answer = await call('create_chronicle', creation(extra), options);
    expect(await rowCounts(h)).toEqual(before);
    return answer;
  };

  it.each(ERAS)(
    'turns 60 cleaned notes into a complete chronicle (%s)',
    async (era) => {
      const answer = await call(
        'create_chronicle',
        creation({ session: { end: '2026-12-14 10:30' } }),
        { era },
      );
      expect(answer).toMatchObject({
        status: 'done',
        name: 'Poste 3, 14/12',
        type: 'manual',
        mode: 'calendar',
        timeZone: 'Europe/Paris',
        session: {
          start: { local: '2026-12-14 09:05:00' },
          end: { local: '2026-12-14 10:30:00' },
          duration: '01:25:00',
        },
        protocol: { categories: 3, observables: 7 },
        readings: { added: 60, comments: 0 },
        excludedFromAnalysis: { count: 0 },
        warnings: [],
        contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        interventionId: expect.stringMatching(/^desk-i\d+$/),
        source: 'desktop',
      });
      expect(answer.readings.byObservable).toContainEqual({
        category: 'Événements',
        observable: 'Appel',
        count: 10,
      });

      const { observation, readings, items } = await stored(answer.id);
      expect(
        validateObservationData({
          name: observation.name,
          readings: readings as IReading[],
        }),
      ).toEqual({ valid: true, errors: [] });
      expect(validateProtocolStructure(items).valid).toBe(true);
      expect(isRequiredEndMissing(observation.meta, readings as any)).toBe(
        false,
      );

      const chronicle = await call('get_chronicle', { id: answer.id });
      expect(chronicle).toMatchObject({
        contentHash: answer.contentHash,
        timeZoneSource: 'stored',
        recording: { state: 'finished' },
        readings: {
          dataReadings: 60,
          markers: 2,
          excludedFromAnalysis: { count: 0 },
        },
      });
      const minutes = await minutesOf(answer.id);
      // Debout, Marche, Assis se suivent toutes les 3, 2 et 1 minutes.
      expect(
        minutes('Debout') + minutes('Marche') + minutes('Assis'),
      ).toBeCloseTo(85, 5);
      expect(minutes('Debout')).toBe(30);
    },
  );

  it('stores what the application would have stored', async () => {
    const { manager } = h.db;
    const protocols = new ProtocolService(
      new ProtocolRepository(Protocol, manager),
    );
    const readingService = new ReadingService(
      new ReadingRepository(Reading, manager),
      {} as ObservationService,
    );
    const observations = new ObservationService(
      new ObservationRepository(Observation, manager),
      protocols,
      new ActivityGraphService(
        new ActivityGraphRepository(ActivityGraph, manager),
      ),
      readingService,
    );
    /** L'interface : création, puis chaque élément avec ses réglages, puis les relevés. */
    const byHand = async (type: ChronicleTypeId, protocol: typeof PROTOCOL) => {
      const { mode, meta } = buildChronicleCreation(type);
      const observation = await observations.create({
        userId: h.users.alice,
        name: 'Même chronique',
        mode,
        meta: { ...meta, timeZone: 'Europe/Paris' },
        protocol: {},
        readings: [],
        activityGraph: {},
      });
      const row = await manager.findOneByOrFail(Protocol, {
        observation: { id: observation.id },
      });
      const items = async () =>
        JSON.parse(
          (await manager.findOneByOrFail(Protocol, { id: row.id })).items,
        );
      const colored = async (item: any) => ({
        ...item,
        graphPreferences: {
          ...item.graphPreferences,
          color: getNewItemColor(await items()),
        },
      });
      for (const [order, category] of protocol.entries()) {
        const action =
          category.kind === 'state'
            ? ProtocolItemActionEnum.Continuous
            : ProtocolItemActionEnum.Discrete;
        const { id } = await protocols.items.addCategory({
          protocolId: row.id,
          order,
          name: category.category,
          action,
          ...(await colored(getNewCategoryDefaults(meta, { action }))),
        });
        for (const entry of category.observables) {
          const observable =
            typeof entry === 'string' ? { name: entry } : entry;
          await protocols.items.addObservable({
            protocolId: row.id,
            categoryId: id,
            ...(await colored(observable)),
          });
        }
      }
      const at = (time: string) => new Date(`2026-12-14T${time}Z`);
      await readingService.createMany(
        [
          ['Début de la chronique', ReadingTypeEnum.START, at('08:05:00')],
          ['Debout', ReadingTypeEnum.DATA, at('08:05:00')],
          ['# Pluie', ReadingTypeEnum.DATA, at('08:06:00')],
          ['Assis', ReadingTypeEnum.DATA, at('08:06:00')],
          ['Fin de la chronique', ReadingTypeEnum.STOP, at('08:10:00')],
        ].map(([name, type, dateTime], sortOrder) => ({
          name,
          type,
          dateTime,
          sortOrder,
          observationId: observation.id,
        })) as any,
      );
      return `desk-${observation.id}`;
    };
    /** Toutes les colonnes, sauf les identifiants et les dates d'écriture. */
    const content = async (id: string) => {
      const { observation, readings, items } = await stored(id);
      const strip = ({ id, createdAt, updatedAt, ...row }: any) => {
        expect(id && createdAt && updatedAt).toBeTruthy();
        return row;
      };
      const withoutIds = (list: any[]): any[] =>
        list.map(({ id, children, ...item }) => {
          expect(id).toMatch(/^[0-9a-f-]{36}$/);
          return {
            ...item,
            ...(children && { children: withoutIds(children) }),
          };
        });
      const { protocol, activityGraph, user, ...row } = observation;
      return {
        user: user?.id,
        observation: strip(row),
        protocol: { ...strip(protocol), items: withoutIds(items) },
        activityGraph: strip(activityGraph),
        readings: readings.map(strip),
      };
    };

    for (const type of ['manual', 'parcours', 'direct'] as const) {
      const ours = await done({
        name: 'Même chronique',
        type,
        session: { end: '2026-12-14 09:10' },
        readings: [
          { time: '2026-12-14 09:05', observable: 'Debout' },
          { time: '2026-12-14 09:06', comment: 'Pluie' },
          { time: '2026-12-14 09:06', observable: 'Assis' },
        ],
      });
      const theirs = await byHand(type, PROTOCOL);
      expect(await content(ours.id)).toEqual(await content(theirs));
    }
  });

  it('creates 5,000 readings quickly', async () => {
    const readings = notes(5_000, '2026-12-14T09:05:00', 7);
    const start = Date.now();
    const answer = await done({ readings });
    const elapsedMs = Date.now() - start;
    console.info(`create_chronicle, 5000 readings: ${elapsedMs} ms`);
    expect(elapsedMs).toBeLessThan(10_000);
    expect(answer).toMatchObject({
      readings: { added: 5_000 },
      excludedFromAnalysis: { count: 0 },
    });
    expect((await stored(answer.id)).readings).toHaveLength(5_002);
    const { error } = await refused({ readings: notes(5_001) });
    expect(error.code).toBe('TOO_MANY_READINGS');
  });

  it('answers quickly when everything is wrong', async () => {
    const readings = notes(5_000).map(({ time }, index) => ({
      time,
      observable: `${index} ${'x'.repeat(80)}`,
      category: `${index}`,
    }));
    const observables = Array.from(
      { length: 500 },
      (_, index) => `${'x'.repeat(80)} ${index}`,
    );
    const start = Date.now();
    const answer = await refused({
      protocol: [{ ...POSTURE, observables }],
      readings,
    });
    expect(Date.now() - start).toBeLessThan(5_000);
    expect(answer.error.details.problemCount).toBe(5_000);
    expect(answer.error.details.problems).toHaveLength(50);
    expect(JSON.stringify(answer).length).toBeLessThan(60_000);

    const { id } = await done({ readings: [] });
    const begin = Date.now();
    const adding = await call('add_readings', {
      chronicleId: id,
      onUnknownObservable: 'add',
      readings: readings.map((row) => ({ ...row, category: 'Posture' })),
    });
    expect(Date.now() - begin).toBeLessThan(5_000);
    expect(problemsOf(adding)[0].code).toBe('PROTOCOL_TOO_LARGE');
  });

  describe('times', () => {
    const instants = async (id: string) =>
      (await stored(id)).readings
        .filter(({ type }) => type === ReadingTypeEnum.DATA)
        .map(({ dateTime }) => dateTime.toISOString());
    const at = (...times: string[]) => ({
      readings: times.map((time) => ({ time, observable: 'Debout' })),
    });

    it('reads local times across midnight and both clock changes', async () => {
      const winter = await done(
        at(
          '2026-10-24 23:50',
          '2026-10-25 00:10:30',
          '2026-10-25 01:59',
          '2026-10-25T02:30:00+02:00',
          '2026-10-25T02:30:00+01:00',
          '2026-10-25 03:00',
        ),
      );
      expect(await instants(winter.id)).toEqual([
        '2026-10-24T21:50:00.000Z',
        '2026-10-24T22:10:30.000Z',
        '2026-10-24T23:59:00.000Z',
        '2026-10-25T00:30:00.000Z',
        '2026-10-25T01:30:00.000Z',
        '2026-10-25T02:00:00.000Z',
      ]);
      // Quatre heures dix : l'heure doublée compte.
      expect(winter.session.duration).toBe('04:10:00');
      const spring = await done(at('2026-03-29 01:59', '2026-03-29 03:01'));
      expect(spring.session.duration).toBe('00:02:00');
    });

    it('refuses an ambiguous or missing hour, naming the row and both instants', async () => {
      const problems = problemsOf(
        await refused(
          at('2026-10-25 01:00', '2026-10-25 02:30', '2026-03-29 02:30'),
        ),
      );
      expect(problems).toHaveLength(2);
      expect(problems[0]).toMatchObject({
        field: 'readings[1].time',
        code: 'AMBIGUOUS_TIME',
        suggestions: ['2026-10-25T02:30:00+02:00', '2026-10-25T02:30:00+01:00'],
      });
      expect(problems[1]).toMatchObject({
        field: 'readings[2].time',
        code: 'NONEXISTENT_TIME',
      });
    });

    it('handles a zone whose clocks move by half an hour', async () => {
      const { id } = await done({
        timeZone: 'Australia/Lord_Howe',
        ...at('2026-04-05 01:15', '2026-04-05 02:15'),
      });
      expect(await instants(id)).toEqual([
        '2026-04-04T14:15:00.000Z',
        '2026-04-04T15:45:00.000Z',
      ]);
      const [problem] = problemsOf(
        await refused({
          timeZone: 'Australia/Lord_Howe',
          ...at('2026-04-05 01:45'),
        }),
      );
      expect(problem.code).toBe('AMBIGUOUS_TIME');
    });

    it('needs a zone on the website, and says which one it assumed on the desktop', async () => {
      const assumed = await done({ timeZone: undefined });
      expect(assumed.timeZone).toBe(getLocalTimeZone());
      expect(assumed.timeZoneNote).toContain('this computer');
      expect((await stored(assumed.id)).observation.meta?.timeZone).toBe(
        getLocalTimeZone(),
      );

      const web = { ctx: h.context('alice', { door: 'web' }) };
      expect(problemsOf(await refused({ timeZone: undefined }, web))).toEqual([
        expect.objectContaining({
          field: 'timeZone',
          code: 'TIME_ZONE_REQUIRED',
        }),
      ]);
      for (const timeZone of ['Paris', '+01:00', '']) {
        expect(problemsOf(await refused({ timeZone }))[0].code).toBe(
          'INVALID_TIME_ZONE',
        );
      }
      const ok = await call('create_chronicle', creation(), web);
      expect(ok.id).toMatch(/^web-\d+$/);
    });

    it('stores elapsed times as the application does', async () => {
      const readings = ['00:00:00', '90s', '750000ms', '01:02:03.250'].map(
        (time) => ({ time, observable: 'Debout' }),
      );
      const answer = await done({
        mode: 'chronometer',
        timeZone: undefined,
        readings,
      });
      expect(answer).toMatchObject({
        mode: 'chronometer',
        session: {
          start: { elapsed: '00:00:00' },
          end: { elapsed: '01:02:03.250' },
        },
      });
      const { observation, readings: rows } = await stored(answer.id);
      expect(observation.mode).toBe(ObservationModeEnum.Chronometer);
      expect(resolveChronicleType(observation)).toBe('manual');
      expect(
        rows
          .filter(({ type }) => type === ReadingTypeEnum.DATA)
          .map(({ dateTime }) => dateTime.getTime()),
      ).toEqual(
        [0, 90_000, 750_000, 3_723_250].map(
          (ms) => EXCHANGE_CHRONOMETER_ZERO_MS + ms,
        ),
      );
      const problems = problemsOf(
        await refused({
          mode: 'chronometer',
          readings: ['90', '12:30', '2026-12-14 09:05'].map((time) => ({
            time,
            observable: 'Debout',
          })),
        }),
      );
      expect(problems.map(({ field }) => field)).toEqual([
        'readings[0].time',
        'readings[1].time',
        'readings[2].time',
      ]);
      expect(problems[0].message).toContain('has no unit');
    });

    it('warns when times go back by half a day', async () => {
      const { warnings } = await done(
        at('2026-12-14 23:50', '2026-12-14 00:10'),
      );
      expect(warnings.join()).toMatch(/go back .*readings\[1\]/);
    });
  });

  describe('session', () => {
    const reading = { time: '2026-12-14 09:05', observable: 'Debout' };

    it('takes the first and last readings by default, and says so', async () => {
      const answer = await done();
      expect(answer.session).toMatchObject({
        start: { local: '2026-12-14 09:05:00' },
        end: { local: '2026-12-14 10:04:00' },
      });
      expect(answer.warnings).toEqual([
        expect.stringContaining('the last state lasts 0 seconds'),
      ]);
      const { readings } = await stored(answer.id);
      expect(readings.map(({ sortOrder }) => sortOrder)).toEqual(
        readings.map((_, index) => index),
      );
      expect(readings[0].type).toBe(ReadingTypeEnum.START);
      expect(readings[61].type).toBe(ReadingTypeEnum.STOP);
    });

    it('stays valid with a single reading, or none', async () => {
      for (const session of [undefined, { start: '2026-12-14 09:05' }]) {
        const one = await done({ readings: [reading], session });
        expect(one.excludedFromAnalysis.count).toBe(0);
        const { observation, readings } = await stored(one.id);
        expect(
          validateObservationData({
            name: observation.name,
            readings: readings as IReading[],
          }).valid,
        ).toBe(true);
      }
      const none = await done({ readings: undefined });
      expect(none.session).toBeNull();
      expect((await stored(none.id)).readings).toEqual([]);
      expect(
        (await call('get_chronicle', { id: none.id })).recording.state,
      ).toBe('not_started');
    });

    it('counts the readings that a given session leaves out', async () => {
      const answer = await done({
        session: { start: '2026-12-14 09:06', end: '2026-12-14 10:00' },
      });
      expect(answer.excludedFromAnalysis).toMatchObject({
        count: 5,
        rows: [0, 56, 57, 58, 59],
        note: expect.stringContaining('outside the session'),
      });
    });

    it('refuses bounds that make no sense', async () => {
      for (const session of [
        { start: '2026-12-14 12:00', end: '2026-12-14 09:00' },
        { start: '2026-12-15 09:00' },
        { end: '2026-12-14 08:00' },
      ]) {
        expect(problemsOf(await refused({ session }))[0]).toMatchObject({
          field: 'session',
          code: 'INVALID_SESSION',
        });
      }
      const [problem] = problemsOf(
        await refused({ readings: [], session: { start: '2026-12-14 09:00' } }),
      );
      expect(problem.field).toBe('session');
    });

    it('keeps the order of simultaneous readings', async () => {
      const names = ['Assis', 'Appel', 'Poste 3', 'Alarme'];
      const { id, warnings } = await done({
        readings: [
          ...names.map((observable) => ({ ...reading, observable })),
          { ...reading, comment: 'fin', observable: undefined },
          { ...reading, observable: 'Appel' },
          { ...reading, observable: 'Debout' },
        ],
        session: { end: '2026-12-14 09:10' },
      });
      const { readings } = await stored(id);
      expect(readings.map(({ name }) => name)).toEqual([
        'Début de la chronique',
        ...names,
        '# fin',
        'Appel',
        'Debout',
        'Fin de la chronique',
      ]);
      expect(warnings).toEqual([
        expect.stringMatching(/Possible duplicates.*readings\[5\]/),
        expect.stringMatching(/Several states.*readings\[6\]/),
      ]);
    });
  });

  describe('protocol', () => {
    it('refuses the same observable in two categories, writing nothing', async () => {
      const problems = problemsOf(
        await refused({
          protocol: [
            { ...POSTURE, observables: ['Debout', 'Autre', 'Debout'] },
            { ...EVENTS, observables: ['Autre'] },
          ],
          readings: [],
        }),
      );
      expect(problems).toEqual([
        expect.objectContaining({
          field: 'protocol[0].observables[2]',
          code: 'DUPLICATE_OBSERVABLE',
        }),
        expect.objectContaining({
          field: 'protocol[1].observables[0]',
          code: 'DUPLICATE_OBSERVABLE',
          message: expect.stringContaining('Autre (événements)'),
        }),
      ]);
    });

    it('reports every problem of a call at once', async () => {
      const readings = notes(20);
      readings[3] = { time: '9h75', observable: 'Debout' };
      readings[7].observable = 'Penché';
      readings[9].observable = 'Penché';
      readings[11].observable = 'Debuot';
      readings[12] = { time: readings[12].time };
      readings[13] = { ...readings[13], comment: 'x' };
      readings[14].category = 'Lieu';
      readings[14].observable = 'Debout';
      readings[15].observable = '#note';
      readings[16] = { time: readings[16].time, comment: ' # ' };
      const answer = await refused({
        name: '  ',
        type: 'parcours',
        mode: 'chronometer',
        readings,
      });
      const fields = problemsOf(answer).map(({ field }) => field);
      expect(fields).toEqual(
        expect.arrayContaining([
          'name',
          'mode',
          'readings[12]',
          'readings[13]',
        ]),
      );
      const problems = problemsOf(
        await refused({ protocol: [...PROTOCOL, { ...EVENTS }], readings }),
      );
      const byField = new Map(problems.map((p) => [`${p.field} ${p.code}`, p]));
      expect([...byField.keys()]).toEqual([
        'protocol[3].category DUPLICATE_CATEGORY',
        'protocol[3].observables[0] DUPLICATE_OBSERVABLE',
        'protocol[3].observables[1] DUPLICATE_OBSERVABLE',
        'readings[3].time INVALID_TIME',
        'readings[12] INVALID_READING',
        'readings[13] INVALID_READING',
        'readings[14].category WRONG_CATEGORY',
        'readings[15].observable INVALID_NAME',
        'readings[16].comment INVALID_COMMENT',
        'readings[7].observable UNKNOWN_OBSERVABLE',
        'readings[11].observable UNKNOWN_OBSERVABLE',
      ]);
      expect(byField.get('readings[7].observable UNKNOWN_OBSERVABLE')).toEqual(
        expect.objectContaining({ rows: [7, 9], rowCount: 2 }),
      );
      expect(
        byField.get('readings[11].observable UNKNOWN_OBSERVABLE')?.suggestions,
      ).toEqual(['Debout']);
    });

    it('needs the kind of each category, and one source of protocol', async () => {
      const before = await rowCounts(h);
      const noKind = { ...POSTURE, kind: undefined };
      const result = await h
        .callTool(alice, 'create_chronicle', creation({ protocol: [noKind] }))
        .catch((error) => ({ isError: true, text: String(error) }));
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).toContain('kind');
      expect(await rowCounts(h)).toEqual(before);
      for (const extra of [
        { protocol: undefined },
        {
          copyProtocolFrom: `desk-${await h.addChronicle('alice', {
            name: 'a',
          })}`,
        },
      ]) {
        const problems = problemsOf(await refused({ ...extra, readings: [] }));
        expect(problems[0].code).toBe('PROTOCOL_REQUIRED');
      }
    });

    it('refuses names that cannot be used', async () => {
      const problems = problemsOf(
        await refused({
          protocol: [
            { ...POSTURE, observables: ['#Debout', ' ', 'x'.repeat(201)] },
          ],
          readings: [],
          description: 'x'.repeat(5_001),
        }),
      );
      expect(problems.map(({ code }) => code)).toEqual([
        'TEXT_TOO_LONG',
        'INVALID_NAME',
        'INVALID_NAME',
        'INVALID_NAME',
      ]);
      const large = await refused({
        protocol: [
          {
            ...POSTURE,
            observables: Array.from({ length: 501 }, (_, n) => `o${n}`),
          },
        ],
        readings: [],
      });
      expect(problemsOf(large)[0].code).toBe('PROTOCOL_TOO_LARGE');
    });

    it('keeps the spelling of the protocol, and lists what it matched', async () => {
      const answer = await done({
        readings: [
          { time: '2026-12-14 09:05', observable: ' DEBOUT ' },
          {
            time: '2026-12-14 09:06',
            observable: 'alarme',
            category: 'evenements',
          },
        ],
      });
      expect(answer.matchedNames).toEqual([
        { sent: ' DEBOUT ', used: 'Debout', count: 1 },
        { sent: 'alarme', used: 'Alarme', count: 1 },
      ]);
      const { readings } = await stored(answer.id);
      expect(readings.map(({ name }) => name)).toContain('Debout');
    });

    it('gives a parcours its friezes and end markers', async () => {
      const answer = await done({
        type: 'parcours',
        protocol: [
          { category: 'Emploi', kind: 'state', observables: ['Ouvrier'] },
          EVENTS,
        ],
        readings: [
          { time: '1998-09-01', observable: 'Ouvrier' },
          { time: '2004-06-30', observable: 'fin · emploi' },
          { time: '2010-01-01', observable: 'Appel' },
        ],
      });
      expect(answer.protocol).toMatchObject({
        observables: 3,
        endMarkers: [{ category: 'Emploi', observable: 'Fin · Emploi' }],
      });
      const { items, observation } = await stored(answer.id);
      expect(items[0]).toMatchObject({
        meta: { explicitEnd: true },
        graphPreferences: { displayMode: 'frieze', color: expect.any(String) },
        children: [{ meta: { role: 'stateEnd' } }, { name: 'Ouvrier' }],
      });
      expect(items[1].graphPreferences.displayMode).toBeUndefined();
      expect(resolveChronicleType(observation)).toBe('parcours');
      const days = (Date.UTC(2004, 5, 30) - Date.UTC(1998, 8, 1)) / 86_400_000;
      expect((await minutesOf(answer.id))('Ouvrier')).toBe(days * 1_440);
    });

    it('creates the groups of the categories, in their order', async () => {
      const [posture, place, events] = creation().protocol;
      const answer = await done({
        protocol: [
          posture,
          { ...place, group: ' Contexte ' },
          { ...events, group: 'Contexte' },
        ],
      });
      const { items, observation } = await stored(answer.id);
      expect(items.map(({ meta }: any) => meta?.group)).toEqual([
        undefined,
        'Contexte',
        'Contexte',
      ]);
      expect((observation.meta as any).categoryGroups).toEqual([
        { name: 'Contexte', showTitle: true },
      ]);
      const groups = [
        {
          name: 'Contexte',
          showTitle: true,
          categories: ['Lieu', 'Événements'],
        },
      ];
      expect(answer.protocol.groups).toEqual(groups);
      const { protocol } = await call('get_chronicle', { id: answer.id });
      expect(protocol.groups).toEqual(groups);

      const problems = problemsOf(
        await refused({
          protocol: [{ ...posture, group: ' ' }, place, events],
        }),
      );
      expect(problems).toEqual([
        expect.objectContaining({
          field: 'protocol[0].group',
          code: 'INVALID_NAME',
        }),
      ]);
    });

    it('keeps the explicit end of a parcours in a group', async () => {
      const answer = await done({
        type: 'parcours',
        readings: [],
        protocol: [
          {
            category: 'Emploi',
            kind: 'state',
            observables: ['Ouvrier'],
            group: 'Travail',
          },
        ],
      });
      expect((await stored(answer.id)).items[0].meta).toEqual({
        explicitEnd: true,
        group: 'Travail',
      });
    });

    it('copies the protocol of another chronicle of the same user', async () => {
      const source = await done({ readings: [] });
      const { items: original } = await stored(source.id);
      // Une référence entre catégories, un groupe, une couleur choisie.
      original[1].graphPreferences.supportCategoryId = original[0].id;
      original[1].meta = { group: 'Contexte' };
      original[0].children[0].graphPreferences.color = '#123456';
      const id = Number(source.id.split('-')[1]);
      await h.db.manager.update(
        Protocol,
        { observation: { id } },
        { items: JSON.stringify(original), description: 'Grille' },
      );
      const groups = [{ name: 'Contexte', showTitle: false }];
      await h.db.manager.update(
        Observation,
        { id },
        { meta: { categoryGroups: groups, zoom: 1 } as any },
      );

      const copy = await done({
        protocol: undefined,
        copyProtocolFrom: source.id,
      });
      const { items, observation } = await stored(copy.id);
      const ids = JSON.stringify(original).match(/[0-9a-f-]{36}/g) ?? [];
      expect(ids.length).toBeGreaterThan(9);
      for (const old of ids) expect(JSON.stringify(items)).not.toContain(old);
      expect(items[1].graphPreferences.supportCategoryId).toBe(items[0].id);
      expect(items[0].children[0].graphPreferences.color).toBe('#123456');
      expect(items.map(({ name }: any) => name)).toEqual(
        original.map(({ name }: any) => name),
      );
      expect(observation.protocol?.description).toBe('Grille');
      expect(observation.meta).toEqual({
        chronicleType: 'manual',
        entryMode: 'manual',
        endRequired: true,
        timeZone: 'Europe/Paris',
        categoryGroups: groups,
      });
    });

    it('does not copy the protocol of someone else, nor of the other door', async () => {
      const bob = await h.addChronicle('bob', { name: 'Bob' });
      const copy = (copyProtocolFrom: string) =>
        refused({ protocol: undefined, copyProtocolFrom, readings: [] });
      expect((await copy(`desk-${bob}`)).error.code).toBe('NOT_FOUND');
      expect((await copy('web-1')).error.code).toBe('WRONG_DOOR');
    });
  });

  it('never stores a video path, and has no argument for it', async () => {
    const before = await rowCounts(h);
    const result = await h
      .callTool(alice, 'create_chronicle', creation({ videoPath: '//host/x' }))
      .catch(() => ({ isError: true }));
    expect(result.isError).toBe(true);
    expect(await rowCounts(h)).toEqual(before);
    expect((await stored((await done()).id)).observation.videoPath).toBeNull();
  });

  it('applies a retried request once', async () => {
    const requestId = 'request-0001';
    const first = await done({ requestId });
    const before = await rowCounts(h);
    const again = await create({ requestId });
    expect(again).toMatchObject({ ...first, replayed: true });
    expect(await rowCounts(h)).toEqual(before);

    await call('undo', { chronicleId: first.id });
    const undone = await create({ requestId });
    expect(undone.message).toContain('then undone');
  });

  it('checks everything in a dry run, and writes nothing', async () => {
    const requestId = 'request-0002';
    const dry = await refused({ dryRun: true, requestId });
    expect(dry).toMatchObject({
      status: 'dry_run',
      readings: { added: 60 },
      excludedFromAnalysis: { count: 0 },
    });
    expect(dry).not.toHaveProperty('id');
    expect(dry).not.toHaveProperty('interventionId');
    problemsOf(await refused({ dryRun: true, name: '' }));
    const real = await done({ requestId });
    const { name, session, protocol, readings, warnings } = real;
    expect(dry).toMatchObject({ name, session, protocol, readings, warnings });
    // Un essai avec un numéro déjà utilisé reste un essai.
    expect((await refused({ dryRun: true, requestId })).status).toBe('dry_run');
  });

  it('respects the quota of the website', async () => {
    await done();
    process.env.WEB_MAX_OBSERVATIONS_PER_USER = '1';
    const web = { ctx: h.context('alice', { door: 'web' }) };
    for (const dryRun of [false, true]) {
      const { error } = await refused({ dryRun }, web);
      expect(error.code).toBe('CHRONICLE_QUOTA_REACHED');
    }
  });

  it('is undone into the trash, and back', async () => {
    const answer = await done({ readings: notes(3) });
    const before = await stored(answer.id);
    const undone = await call('undo', { chronicleId: answer.id });
    expect(undone).toMatchObject({ status: 'done', inTrash: true });
    expect((await call('get_chronicle', { id: answer.id })).error.code).toBe(
      'NOT_FOUND',
    );
    await call('undo', {
      chronicleId: answer.id,
      toInterventionId: undone.interventionId,
    });
    const after = await stored(answer.id);
    expect(after.readings.map(({ id }) => id)).toEqual(
      before.readings.map(({ id }) => id),
    );
    expect(after.items).toEqual(before.items);
    const { interventions } = await call('history', {});
    expect(interventions.map(({ summary }: any) => summary)).toContain(
      'Created "Poste 3, 14/12" with 3 readings',
    );
  });

  it('accepts the examples of the guide as they are written', async () => {
    const recipes = guideText('recipes');
    const examples = [...recipes.matchAll(/^ {3}(\{"[\s\S]*?\})$/gm)].map(
      ([, text]) => JSON.parse(text),
    );
    expect(examples).toHaveLength(3);
    const [toCreate, ...additions] = examples;
    const created = await call('create_chronicle', toCreate);
    expect(created).toMatchObject({ status: 'done', warnings: [] });
    for (const addition of additions) {
      const added = await call('add_readings', {
        ...addition,
        chronicleId: created.id,
      });
      expect(added).toMatchObject({
        status: 'done',
        excludedFromAnalysis: { count: 0 },
      });
    }
  });
});
