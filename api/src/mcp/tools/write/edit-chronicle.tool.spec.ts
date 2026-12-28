import {
  EXCHANGE_CHRONOMETER_ZERO_MS,
  ObservationModeEnum,
  ORIGINAL_READINGS_META_KEY,
  ReadingTypeEnum,
} from '@actograph/core';
import type { McpContext } from '../../contracts/context';
import {
  ChronicleSeed,
  ERAS,
  McpHarness,
  startMcpHarness,
} from '../../test/mcp-harness';
import { at, DAY, editing, utc } from './edit-fixtures';

const { START } = ReadingTypeEnum;
/** Enregistrée en direct et jamais arrêtée. */
const OPEN: ChronicleSeed = {
  ...DAY,
  meta: { timeZone: 'Europe/Paris' },
  readings: (DAY.readings ?? []).slice(0, -1),
};
/** Le Début posé par l'application à l'ouverture d'une saisie encore vide. */
const EMPTY: ChronicleSeed = {
  ...DAY,
  readings: [{ type: START, name: 'Début', dateTime: utc('08:00') }],
};

describe('edit_chronicle', () => {
  let h: McpHarness;
  let alice: McpContext;
  let id: number;
  beforeEach(async () => {
    h = await startMcpHarness();
    alice = h.context('alice', { epoch: await h.enable('alice') });
    id = await h.addChronicle('alice', DAY);
  });
  afterEach(() => h.stop());

  const tools = () => editing(h, () => alice);
  const edit = (args: Record<string, unknown>, chronicle = id, options = {}) =>
    tools().editAndUndo('edit_chronicle', chronicle, args, options);
  const refusals = (args: Record<string, unknown>, chronicle = id) =>
    tools().refusals('edit_chronicle', chronicle, args);

  it.each(ERAS)('changes the name and the description (%s)', async (era) => {
    const { answer, before, after } = await edit(
      { set: { name: '  Poste 3,   matin ', description: 'Équipe A\nJour 1' } },
      id,
      { era },
    );
    expect(answer).toMatchObject({
      name: 'Poste 3, matin',
      previousName: 'Poste 3',
    });
    expect(after).toEqual({
      ...before,
      name: 'Poste 3, matin',
      description: 'Équipe A\nJour 1',
    });
    const problems = await refusals({
      set: { name: ' ', description: 'x'.repeat(5_001) },
    });
    expect(problems.map(({ field }) => field)).toEqual([
      'set.name',
      'set.description',
    ]);
  });

  it('refuses a call without effect', async () => {
    const { refuse } = tools();
    for (const args of [
      {},
      { set: { name: 'Poste 3', timeZone: 'Europe/Paris' } },
    ]) {
      const error = await refuse('edit_chronicle', id, args);
      expect(error.code).toBe('NOTHING_TO_CHANGE');
    }
  });

  it('is applied once for one requestId', async () => {
    const { edit: apply, call, stored } = tools();
    const args = {
      annotations: { add: [{ kind: 'note', at: at('09:30'), text: 'Ici' }] },
      requestId: 'annotate-01',
    };
    const first = await apply('edit_chronicle', id, args);
    const again = await call('edit_chronicle', {
      chronicleId: `desk-${id}`,
      ...args,
    });
    expect(again).toMatchObject({
      replayed: true,
      interventionId: first.interventionId,
      annotations: first.annotations,
    });
    expect((await stored(id)).meta?.annotations.items).toHaveLength(1);
  });

  describe('time zone', () => {
    it('changes the hours shown, not the instants, and says so', async () => {
      const { answer, before, after } = await edit({
        set: { timeZone: 'america/montreal' },
      });
      expect(after.readings).toEqual(before.readings);
      expect(after.meta?.timeZone).toMatch(/^America\//);
      expect(answer.timeZoneChange).toMatchObject({
        from: 'Europe/Paris',
        firstReading: {
          before: at('09:00:00'),
          after: at('03:00:00'),
        },
      });
      expect(answer.warnings.join()).toMatch(/not the instants/);
    });

    it('refuses an offset, and elapsed times', async () => {
      const [offset] = await refusals({ set: { timeZone: '+01:00' } });
      expect(offset.code).toBe('INVALID_TIME_ZONE');
      const chrono = await h.addChronicle('alice', {
        name: 'Chrono',
        mode: ObservationModeEnum.Chronometer,
      });
      const [elapsed] = await refusals(
        { set: { timeZone: 'Europe/Paris' } },
        chrono,
      );
      expect(elapsed.code).toBe('NO_TIME_ZONE');
    });
  });

  describe('type', () => {
    it('follows the rules of the application', async () => {
      const { answer, before, after } = await edit({
        set: { type: 'parcours' },
      });
      expect(answer.typeChange).toEqual({ from: 'manual', to: 'parcours' });
      expect(after.meta?.chronicleType).toBe('parcours');
      expect(after.readings).toEqual(before.readings);
      expect(after.mode).toBe(before.mode);

      const [elapsed] = await refusals({ set: { type: 'chronometer' } });
      expect(elapsed).toMatchObject({
        field: 'set.type',
        code: 'CONVERSION_REFUSED',
      });
      expect(elapsed.message).toMatch(/has readings/);
      const [live] = await refusals({ set: { type: 'direct' } });
      expect(live.message).toMatch(/only an empty chronicle can switch/);
      const [same] = await refusals({ set: { type: 'manual' } });
      expect(same.message).toMatch(/already has this type/);
    });

    it('turns an empty chronicle into elapsed times, without its automatic start', async () => {
      const empty = await h.addChronicle('alice', {
        ...EMPTY,
        meta: {
          ...DAY.meta,
          annotations: {
            v: 1,
            visible: true,
            items: [
              {
                id: 'a_1',
                kind: 'note',
                at: Date.parse(utc('08:05')),
                text: 'x',
              },
            ],
          },
        },
      });
      const { answer, after } = await edit(
        { set: { type: 'chronometer' } },
        empty,
      );
      expect(answer.mode).toBe('chronometer');
      expect(after).toMatchObject({ mode: 'chronometer', readings: [] });
      expect(after.meta?.entryMode).toBeUndefined();
      expect(after.meta?.annotations.items[0].at).toBe(
        EXCHANGE_CHRONOMETER_ZERO_MS + 5 * 60_000,
      );
    });

    it('never touches a video', async () => {
      const video = await h.addChronicle('alice', {
        name: 'Film',
        mode: ObservationModeEnum.Chronometer,
      });
      await h.db.query(
        `UPDATE observations SET "videoPath" = '/tmp/film.mp4' WHERE id = ${video}`,
      );
      const [problem] = await refusals({ set: { type: 'chronometer' } }, video);
      expect(problem.message).toMatch(/cannot be removed/);
      const { answer, after } = await edit({ set: { type: 'manual' } }, video);
      expect(after.videoPath).toBe('/tmp/film.mp4');
      expect(JSON.stringify(answer)).not.toContain('film.mp4');
    });
  });

  describe('closeRecording', () => {
    it('adds the end at the last reading, or where asked', async () => {
      const open = await h.addChronicle('alice', OPEN);
      const byDefault = await edit({ closeRecording: {} }, open);
      const last = (rows: Array<{ type: string; at: string }>) =>
        rows[rows.length - 1];
      expect(last(byDefault.after.readings)).toMatchObject({
        type: 'stop',
        at: '2026-12-14T10:30:00.000Z',
      });
      expect(byDefault.after.readings).toHaveLength(12);
      expect(
        byDefault.after.meta?.[ORIGINAL_READINGS_META_KEY],
      ).toBeUndefined();
      expect(byDefault.answer.warnings.join()).toMatch(/Ask the user/);
      const asked = await edit({ closeRecording: { end: at('12:00') } }, open);
      expect(asked.answer.session.end.local).toBe(at('12:00:00'));
      expect(asked.answer.warnings).toEqual([]);

      const [early] = await refusals(
        { closeRecording: { end: at('11:00') } },
        open,
      );
      expect(early.code).toBe('END_BEFORE_LAST_READING');
      const [closed] = await refusals({ closeRecording: {} });
      expect(closed.code).toBe('ALREADY_CLOSED');
      const empty = await h.addChronicle('alice', EMPTY);
      const [nothing] = await refusals({ closeRecording: {} }, empty);
      expect(nothing.code).toBe('NOT_STARTED');
    });

    it('lets an abandoned recording change type in the same call', async () => {
      const open = await h.addChronicle('alice', OPEN);
      const [problem] = await refusals({ set: { type: 'manual' } }, open);
      expect(problem.message).toMatch(/closeRecording/);
      const { answer } = await edit(
        { set: { type: 'manual' }, closeRecording: { end: at('12:00') } },
        open,
      );
      expect(answer.typeChange).toEqual({ from: 'direct', to: 'manual' });
    });

    it('waits for a recording in progress', async () => {
      const now = Date.now();
      const live = await h.addChronicle('alice', {
        ...OPEN,
        readings: [
          { type: START, dateTime: new Date(now - 60_000).toISOString() },
          { name: 'Debout', dateTime: new Date(now - 30_000).toISOString() },
        ],
      });
      const { refuse } = tools();
      for (const [tool, args] of [
        ['edit_chronicle', { closeRecording: {} }],
        ['edit_readings', { operations: [{ op: 'delete', select: {} }] }],
        [
          'edit_protocol',
          { operations: [{ op: 'rename', observable: 'Appel', to: 'x' }] },
        ],
      ] as const) {
        const error = await refuse(tool, live, args);
        expect(error.code).toBe('RECORDING_IN_PROGRESS');
      }
    });
  });

  describe('annotations', () => {
    const NOTE = { kind: 'note', at: at('09:30'), text: 'Ici' };
    const ZONE = {
      kind: 'zone',
      at: at('09:30'),
      to: at('10:00'),
      text: 'Pic',
      observable: 'Assis',
    };

    it('adds, changes and removes them as the application stores them', async () => {
      const { answer, after } = await edit({
        annotations: {
          add: [NOTE, ZONE, { ...NOTE, category: 'tâche', show: 'hover' }],
        },
      });
      expect(answer.annotations).toMatchObject({ added: 3, total: 3 });
      expect(answer.annotations.addedIds).toHaveLength(3);
      expect(after.meta?.annotations).toMatchObject({
        v: 1,
        visible: true,
        items: [
          {
            id: answer.annotations.addedIds[0],
            kind: 'note',
            at: Date.parse(utc('08:30')),
            text: 'Ici',
            show: 'always',
            offset: { dx: 0, dy: -56 },
          },
          {
            kind: 'zone',
            to: Date.parse(utc('09:00')),
            row: {
              category: 'Posture',
              categoryId: 'cat-Posture',
              observable: 'Assis',
              observableId: 'obs-Assis',
            },
          },
          { show: 'hover', row: { categoryId: 'cat-Tâche' } },
        ],
      });

      const { edit: apply, stored } = tools();
      const first = await apply('edit_chronicle', id, {
        annotations: { add: [NOTE, ZONE] },
      });
      const [note, zone] = first.annotations.addedIds;
      await apply('edit_chronicle', id, {
        annotations: {
          update: [
            { id: zone, to: at('10:15'), text: 'Pic long', category: null },
          ],
          remove: [note],
        },
      });
      const { items } = (await stored(id)).meta?.annotations;
      expect(items).toEqual([
        {
          id: zone,
          kind: 'zone',
          at: Date.parse(utc('08:30')),
          to: Date.parse(utc('09:15')),
          text: 'Pic long',
        },
      ]);
    });

    it('reports every problem at once', async () => {
      const { edit: apply } = tools();
      const { annotations } = await apply('edit_chronicle', id, {
        annotations: { add: [NOTE] },
      });
      const [note] = annotations.addedIds;
      const problems = await refusals({
        annotations: {
          add: [
            { ...NOTE, at: at('08:00') },
            { ...NOTE, text: ' ' },
            { ...NOTE, text: 'x'.repeat(501) },
            { ...NOTE, to: at('10:00') },
            { ...ZONE, to: undefined },
            { ...ZONE, to: at('09:00') },
            { ...ZONE, observable: 'Couché' },
            { ...ZONE, category: 'Tâche' },
          ],
          update: [{ id: note }, { id: 'a_none', text: 'x' }],
          remove: [note, 'a_none'],
        },
      });
      expect(problems.map(({ field, code }) => `${field} ${code}`)).toEqual([
        'annotations.remove[1] UNKNOWN_ANNOTATION',
        'annotations.update[0].id DUPLICATE_ID',
        'annotations.update[1].id UNKNOWN_ANNOTATION',
        'annotations.add[0].at OUTSIDE_SESSION',
        'annotations.add[1].text INVALID_TEXT',
        'annotations.add[2].text INVALID_TEXT',
        'annotations.add[3].to INVALID_ZONE',
        'annotations.add[4].to INVALID_ZONE',
        'annotations.add[5].to INVALID_ZONE',
        'annotations.add[6].observable UNKNOWN_OBSERVABLE',
        'annotations.add[7].observable UNKNOWN_OBSERVABLE',
      ]);
    });

    it('sets the shape and colour, hides and shows again', async () => {
      const { edit: apply, call, stored } = tools();
      const items = async () => (await stored(id)).meta?.annotations.items;
      const { annotations } = await apply('edit_chronicle', id, {
        annotations: {
          add: [
            { ...NOTE, shape: 'cloud', color: 'blue', hidden: false },
            { ...ZONE, shape: 'arrow', hidden: true },
          ],
        },
      });
      const [note, zone] = annotations.addedIds;
      expect(await items()).toMatchObject([
        { shape: 'cloud', color: 'blue' },
        { shape: 'arrow', hidden: true },
      ]);
      expect((await items())[0]).not.toHaveProperty('hidden');
      const read = await call('get_chronicle', { id: `desk-${id}` });
      expect(read.annotations.items).toMatchObject([
        { id: note, shape: 'cloud', color: 'blue' },
        { id: zone, shape: 'arrow', color: 'yellow', hidden: true },
      ]);
      expect(read.annotations.items[0]).not.toHaveProperty('hidden');
      expect(read.annotations).not.toHaveProperty('summary');
      expect(read.annotations).not.toHaveProperty('legend');

      const { before, after } = await edit({
        annotations: {
          update: [
            { id: note, hidden: true, shape: 'burst', color: 'red' },
            { id: zone, hidden: false },
          ],
        },
      });
      expect(before.meta?.annotations.items[1].hidden).toBe(true);
      expect(after.meta?.annotations.items[0]).toMatchObject({
        shape: 'burst',
        color: 'red',
        hidden: true,
      });
      expect(after.meta?.annotations.items[1]).not.toHaveProperty('hidden');
    });

    it('refuses a shape of the other kind', async () => {
      const { edit: apply } = tools();
      const { annotations } = await apply('edit_chronicle', id, {
        annotations: { add: [NOTE] },
      });
      const problems = await refusals({
        annotations: {
          add: [
            { ...NOTE, shape: 'arrow' },
            { ...ZONE, shape: 'cloud' },
          ],
          update: [{ id: annotations.addedIds[0], shape: 'span' }],
        },
      });
      expect(problems.map(({ field, code }) => `${field} ${code}`)).toEqual([
        'annotations.update[0].shape INVALID_SHAPE',
        'annotations.add[0].shape INVALID_SHAPE',
        'annotations.add[1].shape INVALID_SHAPE',
      ]);
      expect(problems[1].message).toContain(
        'frame, speech, cloud, burst, text',
      );
    });

    it('writes the summary and the legend, alone, and undo restores them', async () => {
      const texts = {
        annotations: {
          summary: 'Deux pics le matin.\nÀ revoir.',
          legend: { shapes: { cloud: 'Idée' }, colors: { blue: 'Calme' } },
        },
      };
      // `edit` annule puis vérifie que l'état d'avant revient.
      const { answer, after } = await edit(texts);
      expect(answer.annotations).toMatchObject({
        total: 0,
        summaryChanged: true,
        legendChanged: true,
      });
      expect(after.meta?.annotations).toMatchObject({
        items: [],
        summary: texts.annotations.summary,
        legend: texts.annotations.legend,
      });

      const { edit: apply, call, stored } = tools();
      await apply('edit_chronicle', id, texts);
      const read = await call('get_chronicle', { id: `desk-${id}` });
      expect(read.annotations).toMatchObject({
        total: 0,
        summary: texts.annotations.summary,
        legend: texts.annotations.legend,
      });
      await apply('edit_chronicle', id, {
        annotations: {
          summary: '',
          legend: { shapes: { cloud: '' }, colors: { red: 'Alerte' } },
        },
      });
      const { annotations } = (await stored(id)).meta ?? {};
      expect(annotations).not.toHaveProperty('summary');
      expect(annotations.legend).toEqual({
        shapes: {},
        colors: { blue: 'Calme', red: 'Alerte' },
      });
      const problems = await refusals({
        annotations: {
          summary: 'x'.repeat(5_001),
          legend: { colors: { red: 'x'.repeat(41) } },
        },
      });
      expect(problems.map(({ field }) => field)).toEqual([
        'annotations.summary',
        'annotations.legend.colors.red',
      ]);
    });

    it('leaves annotations of a newer version alone', async () => {
      const newer = await h.addChronicle('alice', {
        ...DAY,
        meta: { ...DAY.meta, annotations: { v: 2, visible: true, items: [] } },
      });
      const [problem] = await refusals({ annotations: { add: [NOTE] } }, newer);
      expect(problem.code).toBe('ANNOTATIONS_READ_ONLY');
    });
  });
});
