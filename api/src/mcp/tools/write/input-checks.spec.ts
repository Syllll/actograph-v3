import { ReadingTypeEnum } from '@actograph/core';
import type { McpContext } from '../../contracts/context';
import {
  ChronicleSeed,
  ERAS,
  McpHarness,
  startMcpHarness,
} from '../../test/mcp-harness';
import { category } from '../read/fixtures';
import { at, DAY, editing, utc } from './edit-fixtures';
import { creation, notes, problemsOf } from './fixtures';

/** Des envois mal formés ou douteux : l'IA doit pouvoir se corriger seule. */
describe('what the AI is told about its mistakes', () => {
  let h: McpHarness;
  let alice: McpContext;
  beforeEach(async () => {
    h = await startMcpHarness();
    alice = h.context('alice', { epoch: await h.enable('alice') });
  });
  afterEach(() => h.stop());

  const tools = () => editing(h, () => alice);
  const add = (extra: Partial<ChronicleSeed> = {}) =>
    h.addChronicle('alice', { ...DAY, ...extra });
  const warningsOf = async (tool: string, args: Record<string, unknown>) => {
    const answer = await tools().call(tool, args);
    expect(answer.error).toBeUndefined();
    return (answer.warnings ?? []).join('\n') as string;
  };

  describe('malformed operations', () => {
    it.each([
      [
        'edit_readings',
        { op: 'shift', select: {} },
        'operations[1].by',
        'MISSING_FIELD',
        /required for "shift", and missing/,
      ],
      [
        'edit_readings',
        { op: 'move', by: '+1s' },
        'operations[1].op',
        'UNKNOWN_OPERATION',
        /Send one of "update", "shift", "rename", "delete", "deduplicate"/,
      ],
      [
        'edit_readings',
        { ids: [1] },
        'operations[1].op',
        'UNKNOWN_OPERATION',
        /it is missing/,
      ],
      [
        'edit_readings',
        { op: 'delete', id: 3 },
        'operations[1].id',
        'UNKNOWN_FIELD',
        /Accepted: .*"ids"/,
      ],
      [
        'edit_readings',
        { op: 'delete', ids: ['3'] },
        'operations[1].ids[0]',
        'INVALID_VALUE',
        /a whole number, not a string/,
      ],
      [
        'edit_readings',
        { op: 'update', readings: [{ time: '10:00' }] },
        'operations[1].readings[0].id',
        'MISSING_FIELD',
        /required/,
      ],
      [
        'edit_protocol',
        { op: 'rename', observable: 'Appel' },
        'operations[1].to',
        'MISSING_FIELD',
        /required for "rename"/,
      ],
      [
        'edit_protocol',
        { op: 'setKind', category: 'Posture', kind: 'continuous' },
        'operations[1].kind',
        'INVALID_VALUE',
        /"continuous" is not accepted. Send one of "state", "event"/,
      ],
      [
        'edit_protocol',
        { op: 'setDisplay', category: 'Posture', strokeWidth: 40 },
        'operations[1].strokeWidth',
        'INVALID_VALUE',
        /from 1 to 10/,
      ],
    ])('%s %j', async (tool, bad, field, code, message) => {
      const id = await add();
      const good =
        tool === 'edit_readings'
          ? { op: 'shift', select: {}, by: '+1s', outOfBounds: 'extend' }
          : { op: 'rename', observable: 'Appel', to: 'Coup de fil' };
      const before = await tools().everything();
      for (const era of ERAS) {
        const problems = problemsOf(
          await tools().call(
            tool,
            { chronicleId: `desk-${id}`, operations: [good, bad] },
            { era },
          ),
        );
        // Un seul défaut, le vrai, et non ceux de toutes les formes.
        expect(problems).toEqual([
          { field, code, message: expect.stringMatching(message) },
        ]);
      }
      expect(await tools().everything()).toEqual(before);
    });
  });

  describe('a wrong year', () => {
    it('is said for a new chronicle', async () => {
      const readings = notes(20);
      expect(
        await warningsOf('create_chronicle', creation({ readings })),
      ).not.toContain('Nothing is noted');
      readings[19].time = readings[19].time.replace('2026', '2062');
      expect(
        await warningsOf('create_chronicle', creation({ readings })),
      ).toMatch(
        /Nothing is noted from 2026-12-14 09:23:00.* to 2062-12-14 .* % of the session.*a year, a month or a day is probably wrong/,
      );
    });

    it('is said when it stretches a session', async () => {
      const id = await add();
      const chronicleId = `desk-${id}`;
      const row = { time: '2027-12-14 10:00', observable: 'Appel' };
      const stretched =
        /The session now lasts .*, instead of .*its end went from 2026-12-14 12:00:00.* to 2027-12-14/;
      expect(
        await warningsOf('add_readings', {
          chronicleId,
          readings: [row],
          outOfBounds: 'extend',
          dryRun: true,
        }),
      ).toMatch(stretched);
      const { readings } = await tools().stored(id);
      const last = readings[readings.length - 2];
      expect(
        await warningsOf('edit_readings', {
          chronicleId,
          operations: [
            {
              op: 'update',
              outOfBounds: 'extend',
              readings: [{ id: last.id, time: row.time }],
            },
          ],
          dryRun: true,
        }),
      ).toMatch(stretched);
      const open = await add({ readings: DAY.readings?.slice(0, -1) });
      expect(
        await warningsOf('edit_chronicle', {
          chronicleId: `desk-${open}`,
          closeRecording: { end: '2027-12-14 12:00' },
        }),
      ).toMatch(/The session now lasts/);
      // Une heure de plus n'a rien d'étonnant.
      expect(
        await warningsOf('add_readings', {
          chronicleId,
          readings: [{ ...row, time: at('13:00') }],
          outOfBounds: 'extend',
        }),
      ).not.toContain('session now lasts');
    });

    it('is not suspected in the course of a life', async () => {
      const readings = [1998, 2004, 2021, 2024].map((year) => ({
        time: `${year}-09-01 08:00`,
        observable: 'Debout',
      }));
      expect(
        await warningsOf(
          'create_chronicle',
          creation({ type: 'parcours', readings }),
        ),
      ).not.toContain('Nothing is noted');
    });
  });

  it('reads "m" as minutes, and lists the units otherwise', async () => {
    const id = await add();
    const shift = (by: string) => ({
      operations: [{ op: 'shift', select: { observable: 'Alarme' }, by }],
    });
    const { after } = await tools().editAndUndo(
      'edit_readings',
      id,
      shift('+5m'),
    );
    expect(after.readings.find(({ name }) => name === 'Alarme')?.at).toBe(
      '2026-12-14T10:05:00.000Z',
    );
    const [problem] = await tools().refusals(
      'edit_readings',
      id,
      shift('+1h30'),
    );
    expect(problem.message).toContain('one unit among ms, s, min, h and d');
  });

  it('says when a clock time does not exist on the new day', async () => {
    const id = await add({
      readings: [
        {
          type: ReadingTypeEnum.START,
          name: 'Début',
          dateTime: '2026-03-28T00:00:00Z',
        },
        { name: 'Debout', dateTime: '2026-03-28T01:30:00Z' },
        { name: 'Assis', dateTime: '2026-03-28T09:00:00Z' },
        {
          type: ReadingTypeEnum.STOP,
          name: 'Fin',
          dateTime: '2026-03-28T10:00:00Z',
        },
      ],
    });
    const shifted = (by: string) =>
      warningsOf('edit_readings', {
        chronicleId: `desk-${id}`,
        operations: [{ op: 'shift', select: {}, by, outOfBounds: 'extend' }],
        dryRun: true,
      });
    // Seul « Debout », 2 h 30, tombe dans l'heure sautée.
    expect(await shifted('+1d')).toMatch(
      /1 shifted reading could not keep the clock time.*2026-03-28 02:30:00.* became 2026-03-29 03:30:00/,
    );
    expect(await shifted('+2d')).not.toContain('clock time');
  });

  it('drops half characters, so that readings keep their observable', async () => {
    const answer = await tools().call('create_chronicle', {
      ...creation(),
      name: 'Poste \ud83d',
      protocol: [
        {
          category: 'Posture',
          kind: 'state',
          observables: ['Debout \ud83d', 'Assis 😀'],
        },
      ],
      readings: [
        { time: at('09:00'), observable: 'Debout \ud83d' },
        { time: at('09:10'), observable: 'Assis 😀', description: 'a\udc00b' },
        { time: at('09:20'), comment: 'c\ud83d' },
      ],
    });
    expect(answer.error).toBeUndefined();
    const { name, items, readings } = await tools().stored(
      Number(answer.id.split('-')[1]),
    );
    expect(name).toBe('Poste');
    expect(items[0].children.map((child: any) => child.name)).toEqual([
      'Debout',
      'Assis 😀',
    ]);
    const data = readings.filter(({ type }) => type === 'data');
    expect(data.map((row) => [row.name, row.description])).toEqual([
      ['Debout', null],
      ['Assis 😀', 'ab'],
      ['# c', null],
    ]);
  });

  it('says when a reading falls inside a pause left out of the statistics', async () => {
    const paused = (meta: Record<string, unknown> = {}) =>
      add({
        meta: { ...DAY.meta, ...meta },
        items: [category('Posture', 'continuous', ['Debout', 'Assis'])],
        readings: [
          {
            type: ReadingTypeEnum.START,
            name: 'Début',
            dateTime: utc('08:00'),
          },
          { name: 'Debout', dateTime: utc('08:00') },
          {
            type: ReadingTypeEnum.PAUSE_START,
            name: 'Pause',
            dateTime: utc('09:00'),
          },
          {
            type: ReadingTypeEnum.PAUSE_END,
            name: 'Reprise',
            dateTime: utc('10:00'),
          },
          { type: ReadingTypeEnum.STOP, name: 'Fin', dateTime: utc('11:00') },
        ],
      });
    const addAt = (id: number, time: string) =>
      warningsOf('add_readings', {
        chronicleId: `desk-${id}`,
        readings: [{ time: at(time), observable: 'Assis' }],
      });
    expect(await addAt(await paused(), '10:30')).not.toContain('pause');
    const id = await paused({ pausesInStatistics: 'excluded' });
    expect(await addAt(id, '10:30')).toMatch(
      /1 reading of this call is inside a pause/,
    );
    // Seules les lignes de l'envoi comptent.
    expect(await addAt(id, '11:30')).not.toContain('pause');
  });
});
