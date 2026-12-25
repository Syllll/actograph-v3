import {
  ObservationModeEnum,
  ORIGINAL_READINGS_META_KEY,
  readOriginalReadings,
} from '@actograph/core';
import { Protocol } from '@core/observations/entities/protocol.entity';
import { Items } from '@core/observations/services/protocol/items';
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

  describe('groups of categories', () => {
    /** Vie : Posture. Travail (sans titre) : Tâche et Événements, qui vise Vie. */
    const GROUPED = {
      ...DAY,
      meta: {
        ...DAY.meta,
        categoryGroups: [
          { name: 'Travail', showTitle: false },
          { name: 'Vie', showTitle: true },
        ],
      },
      items: (DAY.items as any[]).map((entry, index) => ({
        ...entry,
        meta: { ...entry.meta, group: index ? 'Travail' : 'Vie' },
        ...(index === 2 && {
          graphPreferences: {
            displayMode: 'verticalLine',
            supportGroupName: 'Vie',
          },
        }),
      })),
    };
    const grouped = () => h.addChronicle('alice', GROUPED);
    const groupsOf = ({ items }: StoredChronicle) =>
      items.map(({ meta }) => meta?.group ?? null);
    const target = (chronicle: StoredChronicle) =>
      item(chronicle, 'Événements').graphPreferences.supportGroupName;

    it.each(ERAS)('creates groups, without a declaration (%s)', async (era) => {
      const operations = [
        { op: 'setGroup', category: 'tâche', group: ' Travail ' },
        { op: 'setGroup', category: 'Posture', group: 'Corps' },
        { op: 'setGroup', category: 'Événements', group: 'Travail' },
      ];
      const { answer, before, after } = await tools().editAndUndo(
        'edit_protocol',
        id,
        { operations },
        { era },
      );
      expect(before.meta).not.toHaveProperty('categoryGroups');
      expect(groupsOf(after)).toEqual(['Corps', 'Travail', 'Travail']);
      // Dans l'ordre des opérations, et non du protocole.
      expect(after.meta?.categoryGroups).toEqual([
        { name: 'Travail', showTitle: true },
        { name: 'Corps', showTitle: true },
      ]);
      expect(item(after, 'Tâche').meta.explicitEnd).toBe(true);
      expect(after.readings).toEqual(before.readings);
      expect(answer.operations).toEqual([
        {
          op: 'setGroup',
          category: 'Tâche',
          group: 'Travail',
          groupCreated: true,
        },
        {
          op: 'setGroup',
          category: 'Posture',
          group: 'Corps',
          groupCreated: true,
        },
        { op: 'setGroup', category: 'Événements', group: 'Travail' },
      ]);
      expect(answer.protocol.groups).toEqual([
        {
          name: 'Travail',
          showTitle: true,
          categories: ['Tâche', 'Événements'],
        },
        { name: 'Corps', showTitle: true, categories: ['Posture'] },
      ]);
      expect(answer.warnings).toEqual([
        expect.stringMatching(
          /order of the categories.*"Tâche", "Événements", "Posture"/,
        ),
      ]);
    });

    it('tells the history what changed', async () => {
      const { edit: apply, call } = tools();
      const chronicle = await grouped();
      await apply('edit_protocol', chronicle, {
        operations: [
          { op: 'setGroup', category: 'Posture', group: 'Corps' },
          { op: 'setGroup', category: 'Tâche', group: null },
          { op: 'editGroup', group: 'Corps', to: 'Gestes', position: 0 },
          { op: 'editGroup', group: 'Gestes', showTitle: false },
          { op: 'removeGroup', group: 'Travail' },
        ],
      });
      const { interventions } = await call('history', {
        chronicleId: `desk-${chronicle}`,
      });
      expect(interventions[0].summary).toBe(
        'Put "Posture" in the new group "Corps"; Took "Tâche" out of the group "Travail"; Renamed the group "Corps" to "Gestes"; Moved the group "Gestes"; Hid the title of the group "Gestes"; Removed the group "Travail" and kept its 1 category',
      );
    });

    it('adds a category in a new group, or in an existing one', async () => {
      const add = (name: string, group: string) => ({
        op: 'addCategory',
        name,
        kind: 'event',
        observables: [`${name} 1`],
        group,
      });
      const { answer, after } = await edit(
        [add('Bruit', 'Milieu'), add('Pause', 'Vie')],
        await grouped(),
      );
      expect(item(after, 'Bruit').meta).toEqual({ group: 'Milieu' });
      expect(item(after, 'Pause').meta).toEqual({ group: 'Vie' });
      expect(after.meta?.categoryGroups.map(({ name }: any) => name)).toEqual([
        'Travail',
        'Vie',
        'Milieu',
      ]);
      expect(answer.operations[0]).toMatchObject({ group: 'Milieu' });
      expect(answer.warnings).toEqual([]);
      // La déclaration reste exigée pour une catégorie.
      const [problem] = await tools().refusals('edit_protocol', id, {
        operations: [add('Bruit', 'Milieu')],
      });
      expect(problem.code).toBe('PROTOCOL_BASIS_REQUIRED');
    });

    it('drops a group that loses its last category, and its targets', async () => {
      const { answer, after } = await edit(
        [{ op: 'setGroup', category: 'Posture', group: null }],
        await grouped(),
      );
      expect(item(after, 'Posture')).not.toHaveProperty('meta');
      expect(after.meta?.categoryGroups).toEqual([
        { name: 'Travail', showTitle: false },
      ]);
      expect(target(after)).toBeNull();
      expect(answer.warnings.join()).toMatch(
        /"Vie" has no category left.*"Événements" was drawn over the group "Vie"/,
      );
      const removed = await edit(
        [{ op: 'remove', category: 'Posture', readings: 'delete' }],
        await grouped(),
      );
      expect(removed.after.meta?.categoryGroups).toHaveLength(1);
      expect(target(removed.after)).toBeNull();
    });

    it('keeps the place and title of a group emptied then filled again', async () => {
      const { answer, after } = await edit(
        [
          { op: 'setGroup', category: 'Posture', group: null },
          { op: 'setGroup', category: 'Tâche', group: 'Vie' },
        ],
        await grouped(),
      );
      expect(after.meta?.categoryGroups).toEqual(GROUPED.meta.categoryGroups);
      expect(target(after)).toBe('Vie');
      expect(answer.warnings.join()).not.toMatch(/no category left/);
    });

    it('renames a group with its targets, its place and its title', async () => {
      const { answer, after } = await edit(
        [
          { op: 'editGroup', group: 'Vie', to: ' Vie   privée ' },
          { op: 'editGroup', group: 'Travail', to: 'Emploi' },
        ],
        await grouped(),
      );
      expect(groupsOf(after)).toEqual(['Vie privée', 'Emploi', 'Emploi']);
      expect(target(after)).toBe('Vie privée');
      expect(after.meta?.categoryGroups).toEqual([
        { name: 'Emploi', showTitle: false },
        { name: 'Vie privée', showTitle: true },
      ]);
      expect(answer.warnings).toEqual([]);
    });

    it('merges two groups when the new name is taken, like the application', async () => {
      const chronicle = await grouped();
      const { answer, after } = await edit(
        [{ op: 'editGroup', group: 'Vie', to: 'Travail' }],
        chronicle,
      );
      expect(answer.operations[0]).toMatchObject({ merged: true });
      expect(answer.warnings.join()).toMatch(/already a group "Travail"/);

      const twin = await grouped();
      const repository = h.db.getRepository(Protocol);
      const service = {
        findOne: (key: number) => repository.findOneBy({ id: key }),
      };
      const [{ id: protocolId }] = await h.db.query(
        `SELECT id FROM protocols WHERE "observationId" = ${twin}`,
      );
      await new Items(service as any, repository as any).renameCategoryGroup({
        protocolId,
        from: 'Vie',
        to: 'Travail',
      });
      const byApp = await tools().stored(twin);
      expect(after.items).toEqual(byApp.items);
      expect(after.meta).toEqual(byApp.meta);
      expect(target(after)).toBe('Travail');
    });

    it('moves a group and shows its title', async () => {
      const { answer, after } = await edit(
        [
          { op: 'editGroup', group: 'Travail', position: 9, showTitle: true },
          { op: 'editGroup', group: 'Vie', showTitle: false },
        ],
        await grouped(),
      );
      expect(after.meta?.categoryGroups).toEqual([
        { name: 'Vie', showTitle: false },
        { name: 'Travail', showTitle: true },
      ]);
      expect(answer.operations[0]).toEqual({
        op: 'editGroup',
        group: 'Travail',
        position: 1,
        showTitle: true,
      });
      expect(answer.warnings).toEqual([]);
    });

    it('dissolves a group and keeps everything else', async () => {
      const { answer, before, after } = await edit(
        [{ op: 'removeGroup', group: 'Vie' }],
        await grouped(),
      );
      expect(names(after)).toEqual([POSTURE, TASK, EVENTS]);
      expect(groupsOf(after)).toEqual([null, 'Travail', 'Travail']);
      expect(after.readings).toEqual(before.readings);
      expect(target(after)).toBeNull();
      expect(answer.operations[0]).toMatchObject({
        categoriesKept: ['Posture'],
      });
      expect(answer.warnings.join()).toMatch(/over the whole graph/);
    });

    it('targets a group created in the same call', async () => {
      const { after } = await edit([
        { op: 'setGroup', category: 'Posture', group: 'Corps' },
        {
          op: 'setDisplay',
          category: 'Événements',
          displayMode: 'verticalLine',
          targetGroup: 'Corps',
        },
        { op: 'editGroup', group: 'Corps', to: 'Gestes' },
      ]);
      expect(target(after)).toBe('Gestes');
    });

    it('refuses what it cannot do, with the groups there are', async () => {
      const chronicle = await grouped();
      const problems = await refusals(
        [
          { op: 'setGroup', category: 'Tâche', group: 'Nouveau' },
          { op: 'editGroup', group: 'vie', showTitle: true },
          { op: 'removeGroup', group: 'Loisirs' },
          { op: 'editGroup', group: 'Vie' },
          { op: 'editGroup', group: 'Vie', to: 'Vie' },
          { op: 'editGroup', group: 'Vie', to: '  ' },
          { op: 'setGroup', category: 'Postur', group: 'Vie' },
          { op: 'setGroup', category: 'Posture', group: 'Vie' },
          { op: 'setGroup', category: 'Posture', group: '' },
          { op: 'setGroup', category: 'Posture', group: 'x'.repeat(201) },
        ],
        chronicle,
      );
      expect(problems.map(({ field, code }) => `${field} ${code}`)).toEqual([
        'operations[1].group UNKNOWN_GROUP',
        'operations[2].group UNKNOWN_GROUP',
        'operations[3] NOTHING_TO_CHANGE',
        'operations[4].to NOTHING_TO_CHANGE',
        'operations[5].to INVALID_NAME',
        'operations[6].category UNKNOWN_CATEGORY',
        'operations[7].group NOTHING_TO_CHANGE',
        'operations[8].group INVALID_NAME',
        'operations[9].group INVALID_NAME',
      ]);
      expect(problems[0].suggestions).toEqual(['Vie']);
      expect(problems[1].message).toContain(
        'Groups: "Travail", "Vie", "Nouveau".',
      );
      const [none] = await refusals([{ op: 'removeGroup', group: 'Vie' }]);
      expect(none.message).toContain('Groups: none.');
      const [ungrouped] = await refusals([
        { op: 'setGroup', category: 'Posture', group: null },
      ]);
      expect(ungrouped.message).toContain('already without a group');
    });

    it('warns about two groups that look the same', async () => {
      const { answer } = await edit([
        { op: 'setGroup', category: 'Posture', group: 'Vie' },
        { op: 'setGroup', category: 'Tâche', group: 'vie' },
      ]);
      expect(answer.warnings.join()).toMatch(/groups "Vie" and "vie" differ/);
    });

    it('writes nothing when nothing changes', async () => {
      const error = await tools().refuse('edit_protocol', await grouped(), {
        operations: [{ op: 'editGroup', group: 'Travail', position: 0 }],
      });
      expect(error.code).toBe('NOTHING_TO_CHANGE');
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
