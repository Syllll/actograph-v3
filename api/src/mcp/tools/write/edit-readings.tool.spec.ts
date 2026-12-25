import {
  EXCHANGE_CHRONOMETER_ZERO_MS,
  ObservationModeEnum,
  ORIGINAL_READINGS_META_KEY,
  readOriginalReadings,
  ReadingTypeEnum,
} from '@actograph/core';
import type { McpContext } from '../../contracts/context';
import { ERAS, McpHarness, startMcpHarness } from '../../test/mcp-harness';
import { CLOCK_CHANGE, TYPICAL } from '../read/fixtures';
import { at, DAY, editing, StoredChronicle, utc } from './edit-fixtures';

const { DATA, START, STOP } = ReadingTypeEnum;

describe('edit_readings', () => {
  let h: McpHarness;
  let alice: McpContext;
  let id: number;
  const environment = { ...process.env };
  beforeEach(async () => {
    h = await startMcpHarness();
    alice = h.context('alice', { epoch: await h.enable('alice') });
    id = await h.addChronicle('alice', DAY);
  });
  afterEach(async () => {
    process.env = { ...environment };
    await h.stop();
  });

  const tools = () => editing(h, () => alice);
  const edit = (operations: unknown[], extra = {}, chronicle = id) =>
    tools().editAndUndo('edit_readings', chronicle, { operations, ...extra });
  const refusals = (operations: unknown[], extra = {}, chronicle = id) =>
    tools().refusals('edit_readings', chronicle, { operations, ...extra });
  const lines = ({ readings }: StoredChronicle) =>
    readings.map(({ at: time, name }) => `${time.slice(11, 16)} ${name}`);
  const idOf = async (line: string, chronicle = id) => {
    const { readings } = await tools().stored(chronicle);
    const row = readings.find(
      ({ at: time, name }) => `${time.slice(11, 16)} ${name}` === line,
    );
    if (!row) throw new Error(`No reading ${line}`);
    return row.id;
  };

  describe('update', () => {
    it('changes only the fields sent, and moves the annotations', async () => {
      const [call, sitting] = [
        await idOf('08:10 Appel'),
        await idOf('08:30 Assis'),
      ];
      const { answer, before, after } = await edit([
        {
          op: 'update',
          readings: [
            { id: call, time: at('09:12'), description: '' },
            { id: sitting, observable: 'penche', description: 'corrigé' },
            { id: await idOf('08:45 # à revoir'), comment: 'vu' },
          ],
        },
      ]);
      expect(answer.operations).toEqual([{ op: 'update', changed: 3 }]);
      expect(answer.excludedFromAnalysis.count).toBe(0);
      const row = (wanted: number) =>
        after.readings.find((reading) => reading.id === wanted);
      expect(row(call)).toMatchObject({
        at: utc('08:12').replace('Z', '.000Z'),
        description: null,
      });
      expect(row(sitting)).toMatchObject({
        name: 'Penché',
        description: 'corrigé',
      });
      expect(lines(after)).toContain('08:45 # vu');
      expect(after.readings).toHaveLength(before.readings.length);
    });

    it('extends the session, or refuses', async () => {
      const readings = [{ id: await idOf('10:30 Debout'), time: at('12:30') }];
      const { answer } = await edit([{ op: 'update', readings }]);
      expect(answer.session.changed).toEqual([
        expect.objectContaining({
          bound: 'end',
          to: expect.objectContaining({ local: at('12:30:00') }),
        }),
      ]);
      const [problem] = await refusals([
        { op: 'update', readings, outOfBounds: 'error' },
      ]);
      expect(problem).toMatchObject({
        field: 'operations[0].readings[0].time',
        code: 'OUTSIDE_SESSION',
      });
    });

    it('reports every problem of the call at once', async () => {
      const start = await idOf('08:00 Début');
      const call = await idOf('08:10 Appel');
      const problems = await refusals([
        {
          op: 'update',
          readings: [
            { id: 999_999, time: at('09:00') },
            { id: start, time: at('08:00') },
            { id: call, time: 'later' },
            { id: call, observable: 'Asis' },
            { id: await idOf('08:40 Appel') },
            {
              id: await idOf('10:00 Alarme'),
              observable: 'Appel',
              comment: 'x',
            },
          ],
        },
        { op: 'delete', ids: [start] },
        { op: 'delete' },
        { op: 'delete', ids: [call], select: {} },
        {
          op: 'delete',
          select: { observable: 'Assi', from: at('12:00'), to: at('09:00') },
        },
        { op: 'delete', select: { comment: true, category: 'Posture' } },
        { op: 'delete', select: { from: at('11:58') } },
      ]);
      expect(problems.map(({ field, code }) => `${field} ${code}`)).toEqual([
        'operations[0].readings DUPLICATE_ID',
        'operations[0].readings UNKNOWN_READING',
        'operations[0].readings SESSION_MARKER',
        'operations[0].readings[2].time INVALID_TIME',
        'operations[0].readings[3].observable UNKNOWN_OBSERVABLE',
        'operations[0].readings[4] NOTHING_TO_CHANGE',
        'operations[0].readings[5] INVALID_READING',
        'operations[1].ids SESSION_MARKER',
        'operations[2] INVALID_SELECTION',
        'operations[3] INVALID_SELECTION',
        'operations[4].select.from INVALID_PERIOD',
        'operations[5].select.comment INVALID_SELECTION',
        'operations[6] NOTHING_SELECTED',
      ]);
      expect(problems[4].suggestions).toContain('Assis');
    });

    it('refuses a call without effect', async () => {
      const error = await tools().refuse('edit_readings', id, {
        operations: [
          {
            op: 'update',
            readings: [
              {
                id: await idOf('08:10 Appel'),
                time: at('09:10'),
                observable: 'Appel',
              },
            ],
          },
          { op: 'deduplicate' },
        ],
      });
      expect(error.code).toBe('NOTHING_TO_CHANGE');
    });

    it('carries an annotation set on a moved reading', async () => {
      const typical = await h.addChronicle('alice', TYPICAL);
      const { answer, after } = await edit(
        [
          {
            op: 'update',
            readings: [
              { id: await idOf('08:00 Debout', typical), time: at('09:05') },
            ],
          },
          {
            op: 'shift',
            select: { observable: 'Assis', to: at('10:00') },
            by: '+5min',
          },
        ],
        {},
        typical,
      );
      expect(answer.error).toBeUndefined();
      expect(after.meta?.annotations.items).toHaveLength(2);
      const note = after.meta?.annotations.items.find(
        ({ id: key }: { id: string }) => key === 'a_1',
      );
      expect(note.at).toBe(Date.parse(utc('08:35')));
      expect(answer.annotationsMoved).toBeGreaterThan(0);
    });
  });

  describe('shift', () => {
    it.each(ERAS)('moves a selection and follows it (%s)', async (era) => {
      const { answer, after } = await tools().editAndUndo(
        'edit_readings',
        id,
        {
          operations: [
            {
              op: 'shift',
              select: { category: 'événements' },
              by: '-00:02:00',
            },
          ],
        },
        { era },
      );
      expect(answer.operations).toEqual([
        { op: 'shift', shifted: 3, by: '-00:02:00' },
      ]);
      expect(lines(after).filter((line) => /Appel|Alarme/.test(line))).toEqual([
        '08:08 Appel',
        '08:38 Appel',
        '09:58 Alarme',
      ]);
      expect(after.readings.filter(({ type }) => type !== DATA)).toHaveLength(
        2,
      );
    });

    it('extends the session, refuses to leave it, and warns about the order', async () => {
      const operation = { op: 'shift', select: {}, by: '+1h' };
      const { answer, after } = await edit([operation]);
      expect(lines(after)[lines(after).length - 1]).toBe('11:30 Fin');
      expect(answer.excludedFromAnalysis.count).toBe(0);
      const [problem] = await refusals([
        { ...operation, outOfBounds: 'error' },
      ]);
      expect(problem.code).toBe('OUTSIDE_SESSION');
      const passing = await edit([
        { op: 'shift', select: { observable: 'Assis' }, by: '+90min' },
      ]);
      expect(passing.answer.warnings.join()).toMatch(/went past/);
      const inside = await edit([{ op: 'shift', select: {}, by: '+10min' }]);
      expect(inside.answer.warnings.join()).toMatch(/kept their times/);
    });

    it('refuses durations without a sign, unit or effect', async () => {
      const problems = await refusals(
        ['90s', '+90', '+0s', '+1.5d', 'demain'].map((by) => ({
          op: 'shift',
          select: {},
          by,
        })),
      );
      expect(problems.map(({ code }) => code)).toEqual(
        Array(5).fill('INVALID_DURATION'),
      );
    });

    it('keeps the clock time over whole days, real time over hours', async () => {
      const night = await h.addChronicle('alice', CLOCK_CHANGE);
      const first = await idOf('20:00 Ronde', night);
      const byDay = await edit(
        [{ op: 'shift', ids: [first], by: '+1d' }],
        {},
        night,
      );
      const time = ({ readings }: StoredChronicle) =>
        readings.find((row) => row.id === first)?.at;
      // 22 h à Paris le lendemain : 25 heures plus tard.
      expect(time(byDay.after)).toBe('2026-10-25T21:00:00.000Z');
      const byHours = await edit(
        [{ op: 'shift', ids: [first], by: '+24h' }],
        {},
        night,
      );
      expect(time(byHours.after)).toBe('2026-10-25T20:00:00.000Z');
    });

    it('never goes before zero in chronometer mode, and keeps the originals', async () => {
      const elapsed = (seconds: number) =>
        new Date(EXCHANGE_CHRONOMETER_ZERO_MS + seconds * 1000).toISOString();
      const chrono = await h.addChronicle('alice', {
        ...DAY,
        meta: {},
        mode: ObservationModeEnum.Chronometer,
        readings: [
          { type: START, dateTime: elapsed(0) },
          { name: 'Debout', dateTime: elapsed(10) },
          { name: 'Assis', dateTime: elapsed(60) },
          { type: STOP, dateTime: elapsed(100) },
        ],
      });
      const [problem] = await refusals(
        [{ op: 'shift', select: {}, by: '-11s' }],
        {},
        chrono,
      );
      expect(problem.code).toBe('OUT_OF_RANGE');
      const { answer, after } = await edit(
        [{ op: 'shift', select: {}, by: '-10s' }],
        {},
        chrono,
      );
      expect(answer.mode).toBe('chronometer');
      const originals = readOriginalReadings(after.meta);
      expect(originals?.readings).toHaveLength(4);
      expect(after.readings[1].at).toBe(elapsed(0));
      // Une saisie manuelle n'en garde pas.
      const manual = await edit([
        { op: 'delete', ids: [await idOf('08:10 Appel')] },
      ]);
      expect(manual.after.meta?.[ORIGINAL_READINGS_META_KEY]).toBeUndefined();
    });

    it('shifts 5,000 readings in one call', async () => {
      const long = await h.addChronicle('alice', {
        ...DAY,
        readings: [
          { type: START, dateTime: utc('08:00') },
          ...Array.from({ length: 5_000 }, (_, index) => ({
            name: ['Debout', 'Assis', 'Penché'][index % 3],
            dateTime: new Date(
              Date.parse(utc('08:00')) + index * 5_000,
            ).toISOString(),
          })),
          { type: STOP, dateTime: utc('20:00') },
        ],
      });
      const begin = Date.now();
      const answer = await tools().call('edit_readings', {
        chronicleId: `desk-${long}`,
        operations: [{ op: 'shift', select: {}, by: '+90s' }],
      });
      const duration = Date.now() - begin;
      expect(answer.operations[0].shifted).toBe(5_000);
      console.info(`edit_readings, shift of 5000: ${duration} ms`);
      expect(duration).toBeLessThan(5_000);
    }, 30_000);
  });

  describe('rename', () => {
    it('gives the readings of one observable to another', async () => {
      const { answer, after } = await edit([
        { op: 'rename', observable: 'Assis', to: 'penché' },
        {
          op: 'rename',
          observable: 'Appel',
          to: 'Assis',
          select: { to: at('09:20') },
        },
      ]);
      expect(answer.operations).toEqual([
        { op: 'rename', renamed: 1, observable: 'Assis', to: 'Penché' },
        { op: 'rename', renamed: 1, observable: 'Appel', to: 'Assis' },
      ]);
      expect(lines(after)).toEqual(
        expect.arrayContaining(['08:30 Penché', '08:10 Assis', '08:40 Appel']),
      );
      expect(answer.warnings.join()).toMatch(/both categories change/);
      expect(answer.readings.byObservable).toEqual(
        expect.arrayContaining([
          { category: 'Événements', observable: 'Appel', before: 2, after: 1 },
        ]),
      );
    });

    it('repairs readings whose name is not in the protocol', async () => {
      const broken = await h.addChronicle('alice', {
        ...DAY,
        readings: [
          ...(DAY.readings ?? []),
          { name: 'Asis', dateTime: utc('10:40'), sortOrder: 0 },
        ],
      });
      const { after } = await edit(
        [{ op: 'rename', observable: 'Asis', to: 'Assis' }],
        {},
        broken,
      );
      expect(lines(after)).toContain('10:40 Assis');
      const problems = await refusals([
        { op: 'rename', observable: 'Assis', to: 'Couché' },
        { op: 'rename', observable: 'Assis', to: 'Assis' },
        {
          op: 'rename',
          observable: 'Assis',
          to: 'Debout',
          select: { from: at('11:00') },
        },
      ]);
      expect(problems.map(({ code }) => code)).toEqual([
        'UNKNOWN_OBSERVABLE',
        'NOTHING_TO_CHANGE',
        'NOTHING_SELECTED',
      ]);
    });
  });

  describe('delete and deduplicate', () => {
    it('deletes a selection and says what it does to durations', async () => {
      const { answer, after } = await edit([
        { op: 'delete', select: { comment: true } },
        { op: 'delete', select: { observable: 'Penché' } },
      ]);
      expect(answer.operations).toEqual([
        { op: 'delete', deleted: 1 },
        { op: 'delete', deleted: 1 },
      ]);
      expect(after.readings).toHaveLength(10);
      expect(answer.warnings.join()).toMatch(/lasts until the next reading/);
    });

    it('keeps the first of true duplicates', async () => {
      const doubled = await h.addChronicle('alice', {
        ...DAY,
        readings: [
          ...(DAY.readings ?? []).slice(0, 11),
          {
            name: 'Appel',
            dateTime: utc('08:40'),
            description: 'client',
            sortOrder: 20,
          },
          {
            name: 'Appel',
            dateTime: utc('08:10'),
            description: 'autre',
            sortOrder: 20,
          },
          // Assis, Debout, Assis au même instant : le dernier fait foi.
          { name: 'Debout', dateTime: utc('08:30'), sortOrder: 20 },
          { name: 'Assis', dateTime: utc('08:30'), sortOrder: 21 },
          { type: STOP, dateTime: utc('11:00'), sortOrder: 30 },
        ],
      });
      const { answer, after } = await edit(
        [{ op: 'deduplicate' }],
        {},
        doubled,
      );
      expect(answer.operations).toEqual([
        { op: 'deduplicate', removed: 1, keptWithDifferentNotes: 1 },
      ]);
      const calls = after.readings.filter(({ name }) => name === 'Appel');
      expect(calls.map(({ description }) => description)).toEqual([
        'chef',
        'autre',
        'client',
      ]);
      expect(
        lines(after).filter((line) => line.startsWith('08:30')),
      ).toHaveLength(3);
    });
  });

  describe('replaceRange', () => {
    const range = (
      from: string,
      to: string,
      readings: unknown[],
      extra = {},
    ) => ({
      op: 'replaceRange',
      category: 'Posture',
      from: at(from),
      to: at(to),
      readings,
      ...extra,
    });
    const posture = (chronicle: StoredChronicle) =>
      lines(chronicle).filter((line) => /Debout|Assis|Penché/.test(line));

    it.each(ERAS)('keeps the states before and after (%s)', async (era) => {
      const { answer, after } = await tools().editAndUndo(
        'edit_readings',
        id,
        {
          operations: [
            range('09:15', '10:45', [
              { time: at('09:15'), observable: 'Penché' },
              { time: at('09:50'), observable: 'Debout', description: 'note' },
            ]),
          ],
        },
        { era },
      );
      expect(posture(after)).toEqual([
        '08:00 Debout',
        '08:15 Penché',
        '08:50 Debout',
        '09:45 Penché',
        '10:30 Debout',
      ]);
      expect(answer.operations[0]).toMatchObject({
        category: 'Posture',
        added: 2,
        resumed: [{ observable: 'Penché', at: at('10:45:00') }],
      });
      // Les autres catégories ne bougent pas.
      expect(lines(after)).toEqual(
        expect.arrayContaining(['08:40 Appel', '09:00 Fin · Tâche']),
      );
    });

    it('starts later than the period, goes to the end, or empties it', async () => {
      const later = await edit([
        range('09:15', '12:00', [{ time: at('09:20'), observable: 'Assis' }]),
      ]);
      expect(posture(later.after)).toEqual(['08:00 Debout', '08:20 Assis']);
      const inside = await edit([range('09:15', '09:45', [])]);
      expect(posture(inside.after)).toEqual([
        '08:00 Debout',
        '08:45 Assis',
        '09:30 Penché',
        '10:30 Debout',
      ]);
      const same = await edit([
        range('09:00', '09:30', [{ time: at('09:10'), observable: 'Penché' }]),
      ]);
      expect(posture(same.after).slice(0, 2)).toEqual([
        '08:10 Penché',
        '08:30 Assis',
      ]);
    });

    it('uses the end marker of the category', async () => {
      const { after } = await edit([
        {
          ...range('10:15', '10:45', [
            { time: at('10:15'), observable: 'Contrôle' },
          ]),
          category: 'Tâche',
        },
      ]);
      expect(
        lines(after).filter((l) => /Montage|Contrôle|Tâche/.test(l)),
      ).toEqual([
        '08:00 Montage',
        '09:00 Fin · Tâche',
        '09:15 Contrôle',
        '09:45 Fin · Tâche',
      ]);
    });

    it('extends the session before its start', async () => {
      const { answer, after } = await edit([
        range('08:30', '08:45', [{ time: at('08:30'), observable: 'Assis' }]),
      ]);
      expect(lines(after)[0]).toBe('07:30 Début');
      expect(answer.excludedFromAnalysis.count).toBe(0);
      expect(answer.warnings.join()).toMatch(/lasts until the next one/);
      const [problem] = await refusals([
        range('08:30', '08:45', [{ time: at('08:30'), observable: 'Assis' }], {
          outOfBounds: 'error',
        }),
      ]);
      expect(problem.code).toBe('OUTSIDE_SESSION');
    });

    it('explains every refusal', async () => {
      const row = { time: at('09:20'), observable: 'Assis' };
      const problems = await refusals([
        range('09:15', '13:00', [row]),
        range('10:00', '09:00', []),
        range('10:00', '11:00', [row]),
        range('09:00', '11:00', [{ time: at('09:20'), observable: 'Appel' }]),
        { ...range('09:00', '11:00', []), category: 'Événements' },
        { ...range('09:00', '11:00', []), category: 'Postures' },
      ]);
      expect(problems.map(({ code }) => code)).toEqual([
        'CROSSES_SESSION_END',
        'INVALID_PERIOD',
        'OUTSIDE_RANGE',
        'UNKNOWN_OBSERVABLE',
        'NOT_A_STATE_CATEGORY',
        'UNKNOWN_CATEGORY',
      ]);
    });
  });

  describe('one intervention', () => {
    it('applies nothing when the last operation is wrong', async () => {
      await refusals([
        { op: 'delete', select: { observable: 'Appel' } },
        { op: 'rename', observable: 'Assis', to: 'Couché' },
      ]);
    });

    it('is applied once for one requestId', async () => {
      const { edit: apply, call, stored } = tools();
      const args = {
        operations: [
          { op: 'shift', select: { observable: 'Appel' }, by: '+60s' },
        ],
        requestId: 'shift-0001',
      };
      const first = await apply('edit_readings', id, args);
      const after = await stored(id);
      const again = await call('edit_readings', {
        chronicleId: `desk-${id}`,
        ...args,
      });
      expect(again).toMatchObject({
        replayed: true,
        interventionId: first.interventionId,
      });
      expect(await stored(id)).toEqual(after);
      const history = await call('history', { chronicleId: `desk-${id}` });
      expect(history.interventions[0].summary).toContain(
        'Shifted 2 readings by +60s',
      );
    });

    it('needs a time zone when none is stored on the web', async () => {
      const bare = await h.addChronicle('alice', {
        ...DAY,
        meta: { entryMode: 'manual' },
      });
      const web = h.context('alice', { door: 'web', epoch: alice.epoch });
      const send = (operations: unknown[], extra = {}) =>
        tools().call(
          'edit_readings',
          { chronicleId: `web-${bare}`, operations, ...extra },
          { ctx: web },
        );
      const timed = [{ op: 'delete', select: { to: at('09:15') } }];
      const missing = await send(timed);
      expect(missing.error.details.problems[0].code).toBe('TIME_ZONE_REQUIRED');
      const given = await send(timed, {
        timeZone: 'Europe/Paris',
        dryRun: true,
      });
      expect(given.operations[0].deleted).toBe(3);
      const untimed = await send([
        { op: 'rename', observable: 'Assis', to: 'Debout' },
      ]);
      expect(untimed.status).toBe('done');
    });
  });

  describe('emptying', () => {
    const wide = { op: 'delete', select: {} };

    it('asks before a wide deletion, once, for this call only', async () => {
      const { asksToConfirm, call, everything, stored } = tools();
      const args = { operations: [wide] };
      const ticket = await asksToConfirm('edit_readings', id, args);
      const other = await h.addChronicle('alice', DAY);
      const bob = h.context('bob', { epoch: await h.enable('bob') });
      const before = await everything();
      const wrong = [
        call('edit_readings', {
          chronicleId: `desk-${id}`,
          operations: [{ ...wide, select: { comment: false } }],
          confirmationTicket: ticket,
        }),
        call('edit_readings', {
          chronicleId: `desk-${other}`,
          ...args,
          confirmationTicket: ticket,
        }),
        call('delete_chronicles', {
          ids: [`desk-${id}`],
          confirmationTicket: ticket,
        }),
        call(
          'edit_readings',
          { chronicleId: `desk-${id}`, ...args, confirmationTicket: ticket },
          { ctx: bob },
        ),
      ];
      expect((await Promise.all(wrong)).map(({ error }) => error.code)).toEqual(
        [
          'CONFIRMATION_INVALID',
          'CONFIRMATION_INVALID',
          'CONFIRMATION_INVALID',
          'NOT_FOUND',
        ],
      );
      expect(await everything()).toEqual(before);
      const done = await call('edit_readings', {
        confirmationTicket: ticket,
        ...args,
        chronicleId: `desk-${id}`,
      });
      expect(done.status).toBe('done');
      expect((await stored(id)).readings).toHaveLength(2);
      const undone = await call('undo', { chronicleId: `desk-${id}` });
      expect(undone.error).toBeUndefined();
      expect((await stored(id)).readings).toHaveLength(12);
    });

    it('announces it in a dry run', async () => {
      const trial = await tools().call('edit_readings', {
        chronicleId: `desk-${id}`,
        operations: [wide],
        dryRun: true,
      });
      expect(trial.status).toBe('dry_run');
      expect(trial.warnings[0]).toMatch(/ask for the agreement/);
    });

    it('asks when a period is replaced by nothing', async () => {
      const posture = await h.addChronicle('alice', {
        ...DAY,
        readings: (DAY.readings ?? []).filter(
          ({ name = '', type }) => type || /Debout|Assis|Penché/.test(name),
        ),
      });
      await tools().asksToConfirm('edit_readings', posture, {
        operations: [
          {
            op: 'replaceRange',
            category: 'Posture',
            from: at('09:00'),
            to: at('12:00'),
            readings: [],
          },
        ],
      });
    });

    it('asks when several small calls add up', async () => {
      const { edit: apply, asksToConfirm } = tools();
      for (const observable of ['Appel', 'Assis', 'Penché']) {
        const operations = [{ op: 'delete', select: { observable } }];
        await apply('edit_readings', id, { operations });
      }
      await asksToConfirm('edit_readings', id, {
        operations: [{ op: 'delete', select: { observable: 'Debout' } }],
      });
    });
  });
});
