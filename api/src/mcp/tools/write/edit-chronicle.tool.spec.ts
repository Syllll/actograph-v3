import {
  EXCHANGE_CHRONOMETER_ZERO_MS,
  ObservationModeEnum,
  ORIGINAL_READINGS_META_KEY,
  readAnnotations,
  ReadingTypeEnum,
  resolveAnnotationsForGraph,
} from '@actograph/core';
import type { McpContext } from '../../contracts/context';
import {
  ChronicleSeed,
  ERAS,
  McpHarness,
  startMcpHarness,
} from '../../test/mcp-harness';
import { category, CHRONOMETER } from '../read/fixtures';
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

    it('moves the frame of a note without changing what it points at', async () => {
      const { edit: apply, call, stored } = tools();
      const offsets = async () => {
        const read = await call('get_chronicle', { id: `desk-${id}` });
        const items: any[] = read.annotations.items;
        return Object.fromEntries(items.map((x) => [x.text, x.offset]));
      };
      const { annotations } = await apply('edit_chronicle', id, {
        annotations: {
          add: [
            NOTE,
            { ...NOTE, text: 'Là', offset: { dx: 80.4 } },
            { ...ZONE, shape: 'arrow' },
            { ...ZONE, shape: 'span', text: 'Haut', offset: { dy: -30 } },
          ],
        },
      });
      const [note, , arrow, span] = annotations.addedIds;
      expect(await offsets()).toEqual({
        Ici: { dx: 0, dy: -56 },
        Là: { dx: 80, dy: -56 },
        Pic: undefined,
        Haut: { dy: -30 },
      });
      const before = (await stored(id)).meta?.annotations.items;

      await apply('edit_chronicle', id, {
        annotations: {
          update: [
            { id: note, offset: { dx: -120 } },
            { id: arrow, offset: { dx: 0, dy: 40 } },
          ],
        },
      });
      const after = (await stored(id)).meta?.annotations.items;
      expect(after[0]).toEqual({ ...before[0], offset: { dx: -120, dy: -56 } });
      expect(after[2]).toEqual({ ...before[2], offset: { dx: 0, dy: 40 } });

      // `rows` et null rendent la place par défaut.
      await apply('edit_chronicle', id, {
        annotations: {
          update: [
            { id: note, offset: null },
            { id: arrow, offset: null },
            { id: span, rows: [{ category: 'Posture' }] },
          ],
        },
      });
      const last = (await stored(id)).meta?.annotations.items;
      expect(last[0]).toEqual(before[0]);
      expect(last[2]).toEqual(before[2]);
      expect(last[3]).not.toHaveProperty('offset');
    });

    it('refuses an offset that a zone cannot have', async () => {
      const problems = await refusals({
        annotations: {
          add: [
            { ...ZONE, offset: { dy: 10 } },
            { ...ZONE, shape: 'arrow', offset: { dx: 10 } },
            {
              ...ZONE,
              observable: undefined,
              rows: [{ category: 'Posture' }],
              shape: 'span',
              offset: { dy: 10 },
            },
          ],
        },
      });
      expect(problems.map(({ field, code }) => `${field} ${code}`)).toEqual([
        'annotations.add[0].offset INVALID_OFFSET',
        'annotations.add[1].offset INVALID_OFFSET',
        'annotations.add[2].offset INVALID_OFFSET',
      ]);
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

    describe('zone over several rows', () => {
      const ROWS = [
        { category: 'posture', observable: 'assis' },
        { category: 'Événements' },
      ];
      const OVER = {
        kind: 'zone',
        at: at('09:30'),
        to: at('10:00'),
        text: 'Tri',
        rows: ROWS,
      };
      const NAMES = [
        { category: 'Posture', observable: 'Assis' },
        { category: 'Événements' },
      ];
      const STORED = [
        {
          category: 'Posture',
          categoryId: 'cat-Posture',
          observable: 'Assis',
          observableId: 'obs-Assis',
        },
        { category: 'Événements', categoryId: 'cat-Événements' },
      ];
      const place = async (zone: object = OVER) => {
        const { annotations } = await tools().edit('edit_chronicle', id, {
          annotations: { add: [zone] },
        });
        return annotations.addedIds[0] as string;
      };
      const zoneOf = async () =>
        (await tools().stored(id)).meta?.annotations.items[0];
      const read = async () =>
        (await tools().call('get_chronicle', { id: `desk-${id}` })).annotations
          .items[0];

      it('is added, read back and undone', async () => {
        const { after } = await edit({ annotations: { add: [OVER] } });
        expect(after.meta?.annotations.items[0]).toMatchObject({
          rows: STORED,
          row: STORED[0],
        });
        await place();
        expect(await read()).toMatchObject({
          category: 'Posture',
          observable: 'Assis',
          rows: NAMES,
        });
        expect(await read()).not.toHaveProperty('show');
      });

      it('changes its rows, then goes back to one row or the whole graph', async () => {
        const zone = await place({ ...OVER, rows: undefined });
        expect(await read()).not.toHaveProperty('rows');
        const update = (patch: object) => ({
          annotations: { update: [{ id: zone, ...patch }] },
        });
        const { after } = await edit(update({ rows: ROWS }));
        expect(after.meta?.annotations.items[0].rows).toEqual(STORED);

        const { edit: apply } = tools();
        await apply('edit_chronicle', id, update({ rows: ROWS }));
        await apply('edit_chronicle', id, update({ text: 'Scan' }));
        expect((await zoneOf()).rows).toEqual(STORED);
        await apply('edit_chronicle', id, update({ category: 'Tâche' }));
        expect(await zoneOf()).toMatchObject({ row: { category: 'Tâche' } });
        expect(await zoneOf()).not.toHaveProperty('rows');
        await apply('edit_chronicle', id, update({ rows: ROWS }));
        await apply('edit_chronicle', id, update({ category: null }));
        expect(await zoneOf()).not.toHaveProperty('row');
        expect(await zoneOf()).not.toHaveProperty('rows');
      });

      it('refuses what it cannot cover, all at once', async () => {
        const zone = await place();
        const { edit: apply } = tools();
        const { annotations } = await apply('edit_chronicle', id, {
          annotations: { add: [NOTE] },
        });
        const problems = await refusals({
          annotations: {
            update: [
              { id: annotations.addedIds[0], rows: ROWS },
              { id: zone, rows: ROWS, category: null },
            ],
            add: [
              { ...NOTE, rows: ROWS },
              { ...OVER, observable: 'Assis' },
              { ...OVER, rows: [] },
              { ...OVER, rows: Array(51).fill({ category: 'Posture' }) },
              {
                ...OVER,
                rows: [
                  { category: 'Lieu' },
                  { category: 'Posture', observable: 'Appel' },
                  { category: 'Posture' },
                  { category: ' posture' },
                ],
              },
            ],
          },
        });
        expect(problems.map(({ field, code }) => `${field} ${code}`)).toEqual([
          'annotations.update[0].rows INVALID_ROWS',
          'annotations.update[1].rows INVALID_ROWS',
          'annotations.add[0].rows INVALID_ROWS',
          'annotations.add[1].rows INVALID_ROWS',
          'annotations.add[2].rows INVALID_ROWS',
          'annotations.add[3].rows INVALID_ROWS',
          'annotations.add[4].rows[0].category UNKNOWN_CATEGORY',
          'annotations.add[4].rows[1].observable UNKNOWN_OBSERVABLE',
          'annotations.add[4].rows[3] INVALID_ROWS',
        ]);
      });

      it('follows the protocol', async () => {
        const protocol = (...operations: object[]) =>
          tools().edit('edit_protocol', id, { operations });
        await place({
          ...OVER,
          rows: [
            { category: 'Tâche', observable: 'Contrôle' },
            { category: 'Posture', observable: 'Assis' },
            { category: 'Posture', observable: 'Debout' },
            { category: 'Événements' },
          ],
        });
        await protocol(
          { op: 'rename', category: 'Posture', to: 'Corps' },
          { op: 'rename', observable: 'Debout', to: 'Droit' },
          { op: 'move', observable: 'Contrôle', toCategory: 'Corps' },
        );
        expect((await read()).rows).toEqual([
          { category: 'Corps', observable: 'Contrôle' },
          { category: 'Corps', observable: 'Assis' },
          { category: 'Corps', observable: 'Droit' },
          { category: 'Événements' },
        ]);
        // Remplacé par un observable déjà couvert : une seule ligne en reste.
        const { annotationsChanged } = await protocol({
          op: 'remove',
          observable: 'Contrôle',
          readings: 'reassign',
          reassignTo: 'Droit',
        });
        expect(annotationsChanged).toBe(1);
        expect((await read()).rows).toEqual([
          { category: 'Corps', observable: 'Droit' },
          { category: 'Corps', observable: 'Assis' },
          { category: 'Événements' },
        ]);
        const { row, rows } = await zoneOf();
        expect(row).toEqual(rows[0]);
        // Catégorie supprimée : le graphe l'ignore, les autres restent.
        await protocol({
          op: 'remove',
          category: 'Événements',
          readings: 'delete',
        });
        const { meta, items } = await tools().stored(id);
        const [drawn] = resolveAnnotationsForGraph(
          readAnnotations(meta),
          items,
        );
        expect(drawn.rows).toEqual([
          { categoryId: 'cat-Posture', observableName: 'Droit' },
          { categoryId: 'cat-Posture', observableName: 'Assis' },
        ]);
      });

      it('follows a moved reading of any category it covers', async () => {
        await place({
          ...OVER,
          at: at('09:10'),
          to: at('09:30'),
          rows: [{ category: 'Posture' }, { category: 'Événements' }],
        });
        await tools().edit('edit_readings', id, {
          operations: [
            {
              op: 'shift',
              select: { from: at('09:10'), to: at('09:30') },
              by: '+5min',
            },
          ],
        });
        expect(await zoneOf()).toMatchObject({
          at: Date.parse(utc('08:15')),
          to: Date.parse(utc('08:35')),
        });
      });
    });

    it('hides and shows all the annotations', async () => {
      const { edit: apply, call } = tools();
      const read = async () =>
        (await call('get_chronicle', { id: `desk-${id}` })).annotations;
      await apply('edit_chronicle', id, {
        annotations: { add: [{ ...NOTE, show: 'hover' }] },
      });
      expect(await read()).not.toHaveProperty('visible');
      expect((await read()).items[0].show).toBe('hover');
      const { answer, after } = await edit({ annotations: { visible: false } });
      expect(answer.annotations).toMatchObject({ total: 1, visible: false });
      expect(after.meta?.annotations).toMatchObject({ visible: false });
      expect(after.meta?.annotations.items).toHaveLength(1);

      await apply('edit_chronicle', id, { annotations: { visible: false } });
      expect(await read()).toMatchObject({ total: 1, visible: false });
      const added = await edit({ annotations: { add: [NOTE] } });
      expect(added.answer.warnings.join()).toMatch(/hidden/);
      const same = await tools().refuse('edit_chronicle', id, {
        annotations: { visible: false },
      });
      expect(same.code).toBe('NOTHING_TO_CHANGE');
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

  describe('display of the graph', () => {
    const read = async (chronicle = id) =>
      (await tools().call('get_chronicle', { id: `desk-${chronicle}` })).graph;

    it.each([
      [{ friezeHeight: 26 }, { graphFriezeHeight: 26 }, undefined],
      [{ friezeLabels: 'auto' }, { graphFriezeLabels: 'auto' }, undefined],
      [{ axisUnit: 'day' }, { graphAxisUnit: 'day' }, undefined],
      [
        { axisOrigin: '2026-12-01' },
        { graphAxisOrigin: '2026-12-01' },
        undefined,
      ],
      [
        { axisOrigin: at('08:00') },
        { graphAxisOrigin: '2026-12-14T08:00:00+01:00' },
        {
          axisOrigin: {
            local: at('08:00:00'),
            instant: '2026-12-14T07:00:00.000Z',
          },
        },
      ],
      [
        { period: { from: at('09:30'), to: at('10:00') } },
        {
          graphTimeRange: {
            start: '2026-12-14T08:30:00.000Z',
            end: '2026-12-14T09:00:00.000Z',
          },
        },
        {
          period: {
            from: {
              local: at('09:30:00'),
              instant: '2026-12-14T08:30:00.000Z',
            },
            to: {
              local: at('10:00:00'),
              instant: '2026-12-14T09:00:00.000Z',
            },
          },
        },
      ],
    ])('%j is written, read back and undone', async (graph, meta, shown) => {
      const { answer, before, after } = await edit({ graph });
      expect(after).toEqual({ ...before, meta: { ...before.meta, ...meta } });
      expect(answer.graph).toEqual(shown ?? graph);
      expect(answer.warnings).toEqual([]);
      expect(await read()).toBeUndefined();
      const written = await tools().edit('edit_chronicle', id, { graph });
      expect(await read()).toEqual(written.graph);
    });

    it('does not count as content, and default values remove the keys', async () => {
      const { edit: apply, call, stored, refuse } = tools();
      const { contentHash } = await call('get_chronicle', { id: `desk-${id}` });
      const before = await stored(id);
      const done = await apply('edit_chronicle', id, {
        graph: {
          friezeHeight: 60,
          friezeLabels: 'inside',
          axisUnit: 'isoWeek',
          axisOrigin: '2026-12-01',
          period: { from: '2026-12-14', to: at('10:00') },
        },
      });
      expect(done.contentHash).toBe(contentHash);
      const defaults = {
        friezeHeight: 40,
        friezeLabels: 'off',
        axisUnit: 'auto',
        axisOrigin: null,
        period: null,
      };
      const reset = await apply('edit_chronicle', id, { graph: defaults });
      expect(reset.graph).toEqual({});
      expect(await stored(id)).toEqual(before);
      const error = await refuse('edit_chronicle', id, { graph: defaults });
      expect(error.code).toBe('NOTHING_TO_CHANGE');
    });

    it('is undone as the display, and stays when only content is undone', async () => {
      const { edit: apply, call, stored } = tools();
      const chronicleId = `desk-${id}`;
      const args = { graph: { friezeHeight: 26 }, requestId: 'display-01' };
      const first = await apply('edit_chronicle', id, args);
      expect(
        await call('edit_chronicle', { chronicleId, ...args }),
      ).toMatchObject({ replayed: true, graph: first.graph });
      await apply('edit_chronicle', id, { set: { name: 'Scan' } });
      await call('undo', { chronicleId });
      expect((await stored(id)).meta?.graphFriezeHeight).toBe(26);
      const undone = await call('undo', { chronicleId });
      expect(undone).toMatchObject({ displayChangesReverted: true });
      expect((await stored(id)).meta).toEqual(DAY.meta);
      await call('undo', {
        chronicleId,
        toInterventionId: undone.interventionId,
      });
      expect((await stored(id)).meta?.graphFriezeHeight).toBe(26);
    });

    it('refuses every wrong value at once', async () => {
      const high = await refusals({
        graph: {
          friezeHeight: 81,
          axisOrigin: '2026-02-30',
          period: { from: at('10:00'), to: at('09:30') },
        },
      });
      expect(high.map(({ field, code }) => `${field} ${code}`)).toEqual([
        'graph.friezeHeight INVALID_VALUE',
        'graph.axisOrigin INVALID_TIME',
        'graph.period INVALID_PERIOD',
      ]);
      expect(high[0].message).toMatch(/12 to 80/);
      const [low, from, to] = await refusals({
        graph: { friezeHeight: 11, period: { from: 'midi', to: '2026-02-30' } },
      });
      expect(low.field).toBe('graph.friezeHeight');
      expect(from.message).toMatch(/^graph\.period\.from: /);
      expect(to.message).toMatch(/^graph\.period\.to: /);
      const [outside] = await refusals({
        graph: { period: { from: '2026-12-15', to: '2026-12-16' } },
      });
      expect(outside.code).toBe('PERIOD_OUTSIDE_SESSION');
    });

    it('warns about what the graph will not show', async () => {
      const { answer } = await edit({
        graph: {
          axisOrigin: at('10:00'),
          period: { from: '2026-12-14', to: '2026-12-14' },
        },
      });
      expect(answer.warnings.join()).toMatch(/no effect/);
      expect(answer.warnings.join()).toMatch(/hides nothing/);
    });

    it('has no dates with elapsed times', async () => {
      const chrono = await h.addChronicle('alice', CHRONOMETER);
      const problems = await refusals(
        { graph: { axisUnit: 'day', axisOrigin: '2026-12-01' } },
        chrono,
      );
      expect(problems.map(({ field, code }) => `${field} ${code}`)).toEqual([
        'graph.axisUnit NO_DATES',
        'graph.axisOrigin NO_DATES',
      ]);
      const { answer } = await edit(
        { graph: { period: { from: '00:10:00', to: '1800s' } } },
        chrono,
      );
      expect(answer.graph.period).toEqual({
        from: { elapsed: '00:10:00', elapsedMs: 600_000 },
        to: { elapsed: '00:30:00', elapsedMs: 1_800_000 },
      });
    });

    it('asks for the time zone only to read a time', async () => {
      const web = h.context('alice', { door: 'web' });
      const plain = await h.addChronicle('alice', {
        ...DAY,
        meta: { entryMode: 'manual' },
        items: [category('Posture', 'continuous', ['Debout'])],
      });
      const send = async (graph: object) =>
        (
          await h.callTool(web, 'edit_chronicle', {
            chronicleId: `web-${plain}`,
            graph,
          })
        ).structuredContent;
      expect(
        (await send({ friezeHeight: 26, axisOrigin: '2026-12-01' })).status,
      ).toBe('done');
      const { error } = await send({ period: { from: '09:00', to: '10:00' } });
      expect(error.details.problems[0].code).toBe('TIME_ZONE_REQUIRED');
    });

    it('never reaches the chronicle of someone else', async () => {
      const bob = await h.addChronicle('bob', DAY);
      for (const args of [
        { graph: { friezeHeight: 26 } },
        { annotations: { visible: false } },
      ]) {
        const { code } = await tools().refuse('edit_chronicle', bob, args);
        expect(code).toBe('NOT_FOUND');
      }
    });
  });
});
