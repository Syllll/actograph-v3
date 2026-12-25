import {
  ObservationModeEnum,
  ORIGINAL_READINGS_META_KEY,
  readOriginalReadings,
} from '@actograph/core';
import type { McpContext } from '../../contracts/context';
import { ERAS, McpHarness, startMcpHarness } from '../../test/mcp-harness';
import { category } from '../read/fixtures';
import { GIVEN } from './fixtures';
import { at, DAY, editing, StoredChronicle, utc } from './edit-fixtures';

describe('edit_protocol', () => {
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
  const edit = (operations: unknown[], chronicle = id, options = {}) =>
    tools().editAndUndo(
      'edit_protocol',
      chronicle,
      { operations, protocolBasis: GIVEN },
      options,
    );
  const refusals = (operations: unknown[], chronicle = id) =>
    tools().refusals('edit_protocol', chronicle, {
      operations,
      protocolBasis: GIVEN,
    });
  const names = ({ items }: StoredChronicle) =>
    items.map(({ name, children }) => [
      name,
      ...(children ?? []).map((child: { name: string }) => child.name),
    ]);
  const item = ({ items }: StoredChronicle, wanted: string) =>
    items
      .flatMap((entry) => [entry, ...(entry.children ?? [])])
      .find(({ name }) => name === wanted);
  const countOf = ({ readings }: StoredChronicle, wanted: string) =>
    readings.filter(({ name }) => name === wanted).length;
  const POSTURE = ['Posture', 'Debout', 'Assis', 'Penché'];
  const TASK = ['Tâche', 'Montage', 'Contrôle', 'Fin · Tâche'];
  const EVENTS = ['Événements', 'Appel', 'Alarme'];

  it.each(ERAS)(
    'adds categories and observables in place (%s)',
    async (era) => {
      const { answer, after } = await edit(
        [
          {
            op: 'addCategory',
            name: 'Lieu',
            kind: 'state',
            observables: ['Poste', { name: 'Magasin', description: 'Stock' }],
            position: 1,
          },
          {
            op: 'addObservable',
            category: 'lieu',
            name: 'Bureau',
            position: 0,
          },
          { op: 'addCategory', name: 'Bruit', kind: 'event' },
        ],
        id,
        { era },
      );
      expect(names(after)).toEqual([
        POSTURE,
        ['Lieu', 'Bureau', 'Poste', 'Magasin'],
        TASK,
        EVENTS,
        ['Bruit'],
      ]);
      expect(answer.operations.map(({ position }: any) => position)).toEqual([
        1, 0, 4,
      ]);
      expect(item(after, 'Magasin').description).toBe('Stock');
      expect(answer.warnings.join()).toMatch(/no observable yet/);
      expect(answer.protocol).toEqual({
        categories: 5,
        observables: 11,
        endMarkers: [{ category: 'Tâche', observable: 'Fin · Tâche' }],
      });
    },
  );

  describe('rename', () => {
    it('renames the readings of an observable and keeps its statistics', async () => {
      const { call, edit: apply, stored } = tools();
      const statistics = async () => {
        const answer = await call('get_statistics', {
          ids: [`desk-${id}`],
          kind: 'category',
          categories: ['Posture'],
        });
        expect(answer.error).toBeUndefined();
        return JSON.stringify(answer);
      };
      const before = await statistics();
      const { id: key } = item(await stored(id), 'Assis');
      const answer = await apply('edit_protocol', id, {
        operations: [{ op: 'rename', observable: 'assis', to: 'Assise' }],
      });
      expect(answer.operations[0]).toMatchObject({
        observable: 'Assis',
        to: 'Assise',
        readingsRenamed: 1,
      });
      const after = await stored(id);
      expect(item(after, 'Assise').id).toBe(key);
      expect(countOf(after, 'Assise')).toBe(1);
      const strip = (text: string) =>
        text.replace(/"contentHash":"\w+"/g, '').replace(/Assise/g, 'Assis');
      expect(before).toContain('Assis');
      expect(strip(await statistics())).toBe(strip(before));
      const undone = await call('undo', { chronicleId: `desk-${id}` });
      expect(undone.error).toBeUndefined();
      expect(await statistics()).toBe(before);
    });

    it('renames a category with its end marker, and swaps two names', async () => {
      const { answer, after } = await edit([
        { op: 'rename', category: 'Tâche', to: 'Activité' },
        { op: 'rename', observable: 'Debout', to: 'x' },
        { op: 'rename', observable: 'Assis', to: 'Debout' },
        { op: 'rename', observable: 'x', to: 'Assis' },
      ]);
      expect(names(after)[1]).toEqual([
        'Activité',
        'Montage',
        'Contrôle',
        'Fin · Activité',
      ]);
      expect(countOf(after, 'Fin · Activité')).toBe(1);
      expect(answer.operations[0].readingsRenamed).toBe(1);
      expect([countOf(after, 'Assis'), countOf(after, 'Debout')]).toEqual([
        2, 1,
      ]);
    });

    it('keeps annotations on what they were set on', async () => {
      const annotated = await h.addChronicle('alice', {
        ...DAY,
        meta: {
          ...DAY.meta,
          annotations: {
            v: 1,
            visible: true,
            items: [
              {
                id: 'a_1',
                kind: 'note',
                at: Date.parse(utc('08:30')),
                row: { category: 'Posture', observable: 'Assis' },
                text: 'Ici',
              },
            ],
          },
        },
      });
      const { answer, after } = await edit(
        [
          { op: 'rename', observable: 'Assis', to: 'Assise' },
          { op: 'rename', category: 'Posture', to: 'Corps' },
        ],
        annotated,
      );
      expect(answer.annotationsChanged).toBe(1);
      expect(after.meta?.annotations.items[0].row).toMatchObject({
        category: 'Corps',
        categoryId: 'cat-Posture',
        observable: 'Assise',
        observableId: 'obs-Assis',
      });
    });

    it('does not guess between two observables with the same name', async () => {
      const legacy = await h.addChronicle('alice', {
        ...DAY,
        items: [
          category('Posture', 'continuous', ['Debout', 'Assis', 'Penché']),
          {
            ...category('Autre', 'continuous', []),
            children: [{ type: 'observable', id: 'twin', name: 'Assis' }],
          },
        ],
      });
      const [problem] = await refusals(
        [{ op: 'rename', observable: 'Assis', to: 'Assise' }],
        legacy,
      );
      expect(problem).toMatchObject({ code: 'AMBIGUOUS_NAME' });
      expect(problem.message).toContain('"twin"');
      const answer = await tools().call('edit_protocol', {
        chronicleId: `desk-${legacy}`,
        operations: [{ op: 'rename', observable: 'twin', to: 'Assise' }],
      });
      expect(answer.operations[0].readingsRenamed).toBe(0);
      expect(answer.warnings.join()).toMatch(/were not renamed/);
    });
  });

  it('moves categories and observables, readings unchanged', async () => {
    const { answer, before, after } = await edit([
      { op: 'move', category: 'Événements', position: 0 },
      { op: 'move', observable: 'Penché', position: 0 },
      { op: 'move', observable: 'Debout', toCategory: 'Tâche', position: 1 },
    ]);
    expect(names(after)).toEqual([
      EVENTS,
      ['Posture', 'Penché', 'Assis'],
      ['Tâche', 'Montage', 'Debout', 'Contrôle', 'Fin · Tâche'],
    ]);
    expect(after.readings).toEqual(before.readings);
    expect(item(after, 'Debout').id).toBe('obs-Debout');
    expect(answer.warnings.join()).toMatch(/durations of both categories/);
  });

  describe('remove', () => {
    it('refuses by default what has readings, and says how many', async () => {
      const problems = await refusals([
        { op: 'remove', observable: 'Appel' },
        { op: 'remove', category: 'Tâche' },
      ]);
      expect(problems.map(({ code }) => code)).toEqual([
        'HAS_READINGS',
        'HAS_READINGS',
      ]);
      expect(problems[0].message).toContain('2 readings');
      const { after } = await edit([{ op: 'remove', observable: 'Contrôle' }]);
      expect(names(after)[1]).toEqual(['Tâche', 'Montage', 'Fin · Tâche']);
    });

    it('deletes or reassigns the readings', async () => {
      const { answer, after } = await edit([
        { op: 'remove', observable: 'Alarme', readings: 'delete' },
        {
          op: 'remove',
          observable: 'Penché',
          readings: 'reassign',
          reassignTo: 'Assis',
        },
      ]);
      expect(answer.operations).toEqual([
        {
          op: 'remove',
          category: 'Événements',
          observable: 'Alarme',
          readingsDeleted: 1,
        },
        {
          op: 'remove',
          category: 'Posture',
          observable: 'Penché',
          readingsReassigned: 1,
          to: 'Assis',
        },
      ]);
      expect(countOf(after, 'Assis')).toBe(2);
      expect(countOf(after, 'Alarme')).toBe(0);
    });

    it('keeps the end of a state an end when a category is merged', async () => {
      const merge = (reassignTo: string) => ({
        op: 'remove',
        category: 'Tâche',
        readings: 'reassign',
        reassignTo,
      });
      const [problem] = await refusals([merge('Debout')]);
      expect(problem.code).toBe('HAS_READINGS');
      const other = {
        ...category('Projet', 'continuous', ['Atelier'], {
          meta: { explicitEnd: true },
        }),
      };
      other.children.push({
        type: 'observable',
        id: 'obs-fin-2',
        name: 'Fin · Projet',
        meta: { role: 'stateEnd' },
      } as any);
      const both = await h.addChronicle('alice', {
        ...DAY,
        items: [...(DAY.items ?? []), other],
      });
      const { after } = await edit([merge('Atelier')], both);
      expect([
        countOf(after, 'Atelier'),
        countOf(after, 'Fin · Projet'),
      ]).toEqual([1, 1]);
    });

    it('drops the references to a removed category', async () => {
      const grouped = await h.addChronicle('alice', {
        ...DAY,
        meta: { ...DAY.meta, categoryGroups: [{ name: 'G', showTitle: true }] },
        items: [
          category('Posture', 'continuous', ['Debout', 'Assis', 'Penché'], {
            graphPreferences: {
              displayMode: 'background',
              supportCategoryId: 'cat-Vide',
            },
          }),
          category('Vide', 'continuous', ['Rien'], { meta: { group: 'G' } }),
        ],
      });
      const { after } = await edit(
        [{ op: 'remove', category: 'Vide' }],
        grouped,
      );
      expect(after.items[0].graphPreferences.supportCategoryId).toBeNull();
      expect(after.meta?.categoryGroups).toEqual([]);
    });
  });

  describe('setDisplay', () => {
    it('sets what the application allows', async () => {
      const { answer, before, after } = await edit([
        {
          op: 'setDisplay',
          category: 'Posture',
          color: 'orange',
          strokeWidth: 4,
          backgroundPattern: 'dots',
          displayMode: 'background',
          targetCategory: 'Tâche',
        },
        {
          op: 'setDisplay',
          category: 'Événements',
          displayMode: 'verticalLine',
          targetCategory: null,
          visible: false,
        },
        {
          op: 'setDisplay',
          observable: 'Appel',
          color: '#ABCDEF',
          showLabel: true,
        },
      ]);
      expect(item(after, 'Posture').graphPreferences).toMatchObject({
        color: '#ffa500',
        strokeWidth: 4,
        backgroundPattern: 'dots',
        displayMode: 'background',
        supportCategoryId: 'cat-Tâche',
      });
      expect(item(after, 'Événements').graphPreferences).toMatchObject({
        displayMode: 'verticalLine',
        visible: false,
      });
      expect(item(after, 'Appel').graphPreferences).toMatchObject({
        showLabel: true,
      });
      expect(after.readings).toEqual(before.readings);
      expect(answer.operations[2].set).toEqual(['color', 'showLabel']);
    });

    it('refuses values the application would ignore', async () => {
      const problems = await refusals([
        { op: 'setDisplay', category: 'Posture' },
        { op: 'setDisplay', category: 'Posture', color: 'bleuté' },
        { op: 'setDisplay', category: 'Posture', displayMode: 'verticalLine' },
        { op: 'setDisplay', category: 'Événements', displayMode: 'frieze' },
        { op: 'setDisplay', category: 'Posture', targetCategory: 'Tâche' },
        { op: 'setDisplay', observable: 'Appel', visible: false },
        {
          op: 'setDisplay',
          category: 'Posture',
          displayMode: 'background',
          targetCategory: 'Posture',
        },
        {
          op: 'setDisplay',
          category: 'Posture',
          displayMode: 'background',
          targetGroup: 'G',
        },
        { op: 'setDisplay', observable: 'Fin · Tâche', color: 'red' },
      ]);
      expect(problems.map(({ code }) => code)).toEqual([
        'NOTHING_TO_CHANGE',
        'INVALID_COLOR',
        'INVALID_DISPLAY',
        'INVALID_DISPLAY',
        'INVALID_DISPLAY',
        'INVALID_DISPLAY',
        'INVALID_DISPLAY',
        'INVALID_DISPLAY',
        'RESERVED_OBSERVABLE',
      ]);
    });
  });

  it('changes the kind of a category, unless it has ends', async () => {
    const { answer, after } = await edit([
      { op: 'setDisplay', category: 'Posture', displayMode: 'frieze' },
      { op: 'setKind', category: 'Posture', kind: 'event' },
      { op: 'setKind', category: 'Événements', kind: 'state' },
    ]);
    expect(item(after, 'Posture')).toMatchObject({
      action: 'discrete',
      graphPreferences: { displayMode: 'normal' },
    });
    expect(item(after, 'Événements').action).toBe('continuous');
    expect(answer.operations[1].readingsAffected).toBe(4);
    expect(answer.warnings.join()).toMatch(/events without duration/);
    const problems = await refusals([
      { op: 'setKind', category: 'Tâche', kind: 'event' },
      { op: 'setKind', category: 'Posture', kind: 'state' },
    ]);
    expect(problems.map(({ code }) => code)).toEqual([
      'HAS_READINGS',
      'NOTHING_TO_CHANGE',
    ]);
    const unused = await h.addChronicle('alice', { ...DAY, readings: [] });
    const ended = await edit(
      [{ op: 'setKind', category: 'Tâche', kind: 'event' }],
      unused,
    );
    expect(names(ended.after)[1]).toEqual(['Tâche', 'Montage', 'Contrôle']);
    expect(item(ended.after, 'Tâche').meta.explicitEnd).toBe(false);
  });

  it('reports every problem at once', async () => {
    const problems = await refusals([
      { op: 'addCategory', name: 'posture', kind: 'state' },
      { op: 'addObservable', category: 'Posture', name: 'Appel' },
      { op: 'addObservable', category: 'Lieu', name: 'Bureau' },
      { op: 'rename', to: 'x' },
      { op: 'rename', observable: 'Assi', to: 'x' },
      { op: 'rename', observable: 'Assis', to: 'Debout' },
      { op: 'rename', observable: 'Assis', to: 'Assis' },
      { op: 'rename', observable: 'Fin · Tâche', to: 'Fini' },
      { op: 'rename', category: 'Tâche', observable: 'Assis', to: 'x' },
      { op: 'move', observable: 'Assis' },
      { op: 'move', observable: 'Assis', toCategory: 'Événements' },
      { op: 'move', category: 'Posture', toCategory: 'Tâche' },
      { op: 'remove', observable: 'Assis', readings: 'reassign' },
      {
        op: 'remove',
        category: 'Posture',
        readings: 'reassign',
        reassignTo: 'Debout',
      },
    ]);
    expect(problems.map(({ field, code }) => `${field} ${code}`)).toEqual([
      'operations[0].name DUPLICATE_CATEGORY',
      'operations[1] DUPLICATE_OBSERVABLE',
      'operations[2].category UNKNOWN_CATEGORY',
      'operations[3] INVALID_INPUT',
      'operations[4].observable UNKNOWN_OBSERVABLE',
      'operations[5].to DUPLICATE_OBSERVABLE',
      'operations[6].to NOTHING_TO_CHANGE',
      'operations[7].observable RESERVED_OBSERVABLE',
      'operations[8].observable UNKNOWN_OBSERVABLE',
      'operations[9] INVALID_MOVE',
      'operations[10].toCategory INVALID_MOVE',
      'operations[11].toCategory INVALID_MOVE',
      'operations[12].reassignTo INVALID_INPUT',
      'operations[13].reassignTo INVALID_INPUT',
    ]);
  });

  it('is applied once for one requestId', async () => {
    const { edit: apply, call, stored } = tools();
    const args = {
      operations: [{ op: 'rename', observable: 'Appel', to: 'Téléphone' }],
      requestId: 'rename-0001',
    };
    const first = await apply('edit_protocol', id, args);
    const after = await stored(id);
    const again = await call('edit_protocol', {
      chronicleId: `desk-${id}`,
      ...args,
    });
    expect(again).toMatchObject({
      replayed: true,
      interventionId: first.interventionId,
    });
    expect(await stored(id)).toEqual(after);
  });

  it('keeps the readings of a live recording before removing some', async () => {
    const live = await h.addChronicle('alice', {
      ...DAY,
      mode: ObservationModeEnum.Calendar,
      meta: { timeZone: 'Europe/Paris' },
    });
    const renamed = await edit(
      [{ op: 'rename', observable: 'Appel', to: 'Téléphone' }],
      live,
    );
    expect(renamed.after.meta?.[ORIGINAL_READINGS_META_KEY]).toBeUndefined();
    const removed = await edit(
      [{ op: 'remove', observable: 'Appel', readings: 'delete' }],
      live,
    );
    expect(readOriginalReadings(removed.after.meta)?.readings).toHaveLength(12);
  });

  describe('emptying', () => {
    const remove = (name: string) => ({
      op: 'remove',
      category: name,
      readings: 'delete',
    });

    it('asks before removing every category, for this call only', async () => {
      const { asksToConfirm, call, everything, stored } = tools();
      const operations = ['Posture', 'Tâche', 'Événements'].map(remove);
      const ticket = await asksToConfirm('edit_protocol', id, { operations });
      const before = await everything();
      for (const [tool, args] of [
        ['edit_protocol', { operations: operations.slice(0, 2) }],
        ['edit_readings', { operations: [{ op: 'delete', select: {} }] }],
      ] as const) {
        const answer = await call(tool, {
          chronicleId: `desk-${id}`,
          ...args,
          confirmationTicket: ticket,
        });
        expect(answer.error.code).toBe('CONFIRMATION_INVALID');
      }
      expect(await everything()).toEqual(before);
      const done = await call('edit_protocol', {
        chronicleId: `desk-${id}`,
        operations,
        confirmationTicket: ticket,
      });
      expect(done.status).toBe('done');
      expect((await stored(id)).items).toEqual([]);
      await call('undo', { chronicleId: `desk-${id}` });
      expect((await stored(id)).items).toHaveLength(3);
    });

    it('asks for the last category even without readings', async () => {
      const empty = await h.addChronicle('alice', { ...DAY, readings: [] });
      const { edit: apply, asksToConfirm } = tools();
      for (const name of ['Posture', 'Tâche']) {
        await apply('edit_protocol', empty, { operations: [remove(name)] });
      }
      await asksToConfirm('edit_protocol', empty, {
        operations: [remove('Événements')],
      });
    });

    it('adds up with deletions made by the other tool', async () => {
      const { edit: apply, asksToConfirm } = tools();
      await apply('edit_readings', id, {
        operations: [{ op: 'delete', select: { to: at('09:10') } }],
      });
      await asksToConfirm('edit_protocol', id, {
        operations: [remove('Posture')],
      });
    });
  });
});
