import { ReadingTypeEnum } from '@actograph/core';
import type { McpContext } from '../../contracts/context';
import { parseInterventionId } from '../../contracts/ids';
import { InterventionHistory } from '../../domain/write/intervention-history';
import { DAY, MINUTE } from '../../domain/write/limits';
import { RetentionJob } from '../../domain/write/retention-job';
import { Undoer } from '../../domain/write/undoer';
import {
  ChronicleSeed,
  McpHarness,
  startMcpHarness,
} from '../../test/mcp-harness';
import { category } from '../read/fixtures';
import { editing } from './edit-fixtures';
import { creation, GIVEN } from './fixtures';

const NAMES = ['Debout', 'Assis', 'Penché', 'Appel', 'Alarme'];
const utc = (minute: number) =>
  new Date(Date.parse('2026-12-14T08:00:00Z') + minute * MINUTE).toISOString();
const seed = (
  count: number,
  name = (index: number) => NAMES[index % 5],
): ChronicleSeed => ({
  name: 'Terrain',
  meta: { entryMode: 'manual', endRequired: true, timeZone: 'Europe/Paris' },
  items: [
    category('Posture', 'continuous', NAMES.slice(0, 3)),
    category('Événements', 'discrete', NAMES.slice(3)),
  ],
  readings: [
    { type: ReadingTypeEnum.START, name: 'Début', dateTime: utc(0) },
    ...Array.from({ length: count }, (_, index) => ({
      name: name(index),
      dateTime: utc(index + 1),
    })),
    { type: ReadingTypeEnum.STOP, name: 'Fin', dateTime: utc(count + 5) },
  ],
});
const comments = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    time: `2026-12-14 09:01:${String(index % 60).padStart(2, '0')}`,
    comment: `n${index}`,
  }));

/** Ce que l'IA fait sans accord doit pouvoir se défaire ; le reste se confirme. */
describe('confirmations and the way back', () => {
  let h: McpHarness;
  let alice: McpContext;
  const environment = { ...process.env };
  beforeEach(async () => {
    h = await startMcpHarness();
    alice = h.context('alice', { epoch: await h.enable('alice') });
  });
  afterEach(async () => {
    process.env = { ...environment };
    jest.restoreAllMocks();
    await h.stop();
  });

  const tools = () => editing(h, () => alice);
  const call = (tool: string, args: Record<string, unknown>, ctx = alice) =>
    tools().call(tool, args, { ctx });
  const add = (count: number, name?: (index: number) => string) =>
    h.addChronicle('alice', seed(count, name));
  const data = async (id: number) =>
    (await tools().stored(id)).readings.filter(({ type }) => type === 'data');
  const idsOf = async (id: number) => (await data(id)).map((row) => row.id);
  const done = async (tool: string, args: Record<string, unknown>) => {
    const answer = await call(tool, args);
    expect(answer.error).toBeUndefined();
    expect(answer.status).toBe('done');
    return answer;
  };
  const describeAs = (id: number, description: string, extra = {}) =>
    done('edit_chronicle', {
      chronicleId: `desk-${id}`,
      set: { description },
      ...extra,
    });
  const descriptionOf = async (id: number) =>
    (await tools().stored(id)).description;
  const age = (ms: number, where = '1 = 1') =>
    h.db.query(
      `UPDATE mcp_interventions SET "createdAt" = "createdAt" - ${ms} WHERE ${where}`,
    );
  const rowsOf = async (table: string, id: number) =>
    Number(
      (
        await h.db.query(
          `SELECT COUNT(*) AS n FROM "${table}" WHERE ${
            table === 'observations' ? 'id' : '"observationId"'
          } = ${id}`,
        )
      )[0].n,
    );

  describe('emptying is judged on what survives', () => {
    it('asks when comments are added first to keep the total', async () => {
      const id = await add(60);
      const ids = await idsOf(id);
      await done('add_readings', {
        chronicleId: `desk-${id}`,
        readings: comments(60),
      });
      const args = { operations: [{ op: 'delete', ids }] };
      const ticket = await tools().asksToConfirm('edit_readings', id, args);
      const { sayToUser } = await call('edit_readings', {
        chronicleId: `desk-${id}`,
        ...args,
      });
      expect(sayToUser).toContain('it had 60 readings');
      expect(sayToUser).toContain('would remain unchanged: 0 readings');
      await done('edit_readings', {
        chronicleId: `desk-${id}`,
        ...args,
        confirmationTicket: ticket,
      });
    });

    it('asks when readings become comments, or another observable', async () => {
      const id = await add(40);
      const rows = await data(id);
      const { asksToConfirm } = tools();
      const update = (change: object) => ({
        operations: [
          {
            op: 'update',
            readings: rows.map((row) => ({ ...change, id: row.id })),
          },
        ],
      });
      await asksToConfirm('edit_readings', id, update({ comment: 'x' }));
      await asksToConfirm('edit_readings', id, update({ observable: 'Appel' }));
      await asksToConfirm('edit_readings', id, {
        operations: NAMES.slice(1).map((observable) => ({
          op: 'rename',
          observable,
          to: 'Debout',
        })),
      });
      // À un même instant, puis dédoublonnés.
      const grouped = await add(40, (index) => NAMES[Math.floor(index / 8)]);
      await asksToConfirm('edit_readings', grouped, {
        operations: [
          {
            op: 'update',
            readings: (
              await idsOf(grouped)
            ).map((id) => ({
              id,
              time: '2026-12-14 09:10',
            })),
          },
          { op: 'deduplicate' },
        ],
      });
    });

    it('asks when the protocol is collapsed, whatever the route', async () => {
      const id = await add(40);
      const merge = (observable: string) => ({
        op: 'remove',
        observable,
        readings: 'reassign',
        reassignTo: 'Debout',
      });
      await tools().asksToConfirm('edit_protocol', id, {
        operations: [
          merge('Assis'),
          merge('Penché'),
          { op: 'remove', category: 'Événements', readings: 'delete' },
        ],
      });
      // Le plus fréquent garde la majorité des relevés, un seul observable reste.
      const uneven = await add(40, (index) =>
        index < 30 ? 'Debout' : NAMES[index % 5],
      );
      const { sayToUser } = await call('edit_protocol', {
        chronicleId: `desk-${uneven}`,
        operations: NAMES.slice(1).map(merge),
      });
      expect(sayToUser).toContain('32 readings, 1 observable in use');
      // Aucune catégorie d'origine, même remplacée par une neuve.
      const bare = await h.addChronicle('alice', { ...seed(0), readings: [] });
      await tools().asksToConfirm('edit_protocol', bare, {
        operations: [
          { op: 'addCategory', name: 'Neuve', kind: 'event' },
          { op: 'remove', category: 'Posture' },
          { op: 'remove', category: 'Événements' },
        ],
        protocolBasis: GIVEN,
      });
    });

    it('adds up small calls of different kinds within 30 minutes', async () => {
      const id = await add(40);
      const chronicleId = `desk-${id}`;
      const ids = await idsOf(id);
      await done('edit_readings', {
        chronicleId,
        operations: [{ op: 'delete', ids: ids.slice(0, 10) }],
      });
      await done('edit_readings', {
        chronicleId,
        operations: [
          {
            op: 'update',
            readings: ids.slice(10, 20).map((id) => ({ id, comment: 'x' })),
          },
        ],
      });
      const last = { operations: [{ op: 'delete', ids: [ids[20]] }] };
      const confirmationTicket = await tools().asksToConfirm(
        'edit_readings',
        id,
        last,
      );
      await done('edit_readings', { chronicleId, ...last, confirmationTicket });
      // L'état de départ est épinglé avec l'action confirmée.
      const pinned = await h.db.query(
        'SELECT id FROM mcp_interventions WHERE pinned ORDER BY id',
      );
      expect(pinned).toHaveLength(2);
    });

    it('does not ask for a rename in the protocol, nor for a kind or a type', async () => {
      const id = await add(40);
      const chronicleId = `desk-${id}`;
      await done('edit_protocol', {
        chronicleId,
        operations: [
          ...NAMES.map((observable) => ({
            op: 'rename',
            observable,
            to: `${observable} bis`,
          })),
          { op: 'rename', category: 'Posture', to: 'Corps' },
          { op: 'setKind', category: 'Événements', kind: 'state' },
        ],
      });
      const ids = await idsOf(id);
      await done('edit_chronicle', { chronicleId, set: { type: 'parcours' } });
      expect(await idsOf(id)).toEqual(ids);
      await done('edit_readings', {
        chronicleId,
        operations: [{ op: 'shift', select: {}, by: '+1h' }],
      });
    });

    it('lets one correct the only readings of a small chronicle', async () => {
      const id = await add(2);
      const chronicleId = `desk-${id}`;
      const [first, second] = await idsOf(id);
      await done('edit_readings', {
        chronicleId,
        operations: [
          {
            op: 'update',
            readings: [
              { id: first, observable: 'Penché' },
              { id: second, observable: 'Appel' },
            ],
          },
        ],
      });
      await tools().asksToConfirm('edit_readings', id, {
        operations: [{ op: 'delete', select: {} }],
      });
    });
  });

  describe('snapshots', () => {
    it('keeps the way back from a confirmed wipe through 31 small writes', async () => {
      const id = await add(60);
      const chronicleId = `desk-${id}`;
      // Prend la photographie épinglée du jour, avant le travail de l'utilisateur.
      await describeAs(id, 'morning');
      await h.db.query(
        `UPDATE readings SET description = 'by hand' WHERE "observationId" = ${id}`,
      );
      const args = {
        chronicleId,
        operations: [{ op: 'delete', select: {} }],
      };
      const asked = await call('edit_readings', args);
      const { confirmationTicket } = asked;
      const wipe = await done('edit_readings', { ...args, confirmationTicket });
      for (let step = 0; step < 31; step++) await describeAs(id, `d${step}`);
      await done('undo', {
        chronicleId,
        toInterventionId: wipe.interventionId,
        includeLater: true,
      });
      const back = await data(id);
      expect(back).toHaveLength(60);
      expect(back.every((row) => row.description === 'by hand')).toBe(true);
    });

    it('walks back the whole kept history, then forward again', async () => {
      const id = await add(1);
      const chronicleId = `desk-${id}`;
      for (let step = 1; step <= 30; step++) await describeAs(id, `d${step}`);
      const undos: string[] = [];
      for (let step = 29; step >= 0; step--) {
        const undone = await done('undo', { chronicleId });
        expect(undone.warnings).toBeUndefined();
        undos.push(undone.interventionId);
        expect(await descriptionOf(id)).toBe(step ? `d${step}` : null);
      }
      expect((await call('undo', { chronicleId })).error.code).toBe(
        'NOTHING_TO_UNDO',
      );
      for (const toInterventionId of undos.slice(-3).reverse()) {
        await done('undo', { chronicleId, toInterventionId });
      }
      expect(await descriptionOf(id)).toBe('d3');
      // Au-delà de 30 annulations gardées, l'historique dit ce qui est perdu.
      const { interventions } = await call('history', { chronicleId });
      expect(interventions[0]).toMatchObject({ canUndo: true });
      expect((await call('undo', { chronicleId })).error.code).toBe(
        'UNDO_EXPIRED',
      );
      const { id: redo } = interventions[0];
      await done('undo', { chronicleId, toInterventionId: redo });
      expect(await descriptionOf(id)).toBe('d2');
    });

    it('says when a change can no longer be undone, and history agrees', async () => {
      process.env.MCP_MAX_SNAPSHOTS_PER_CHRONICLE = '3';
      const id = await add(1);
      const chronicleId = `desk-${id}`;
      const answers = [];
      for (let step = 1; step <= 5; step++) {
        answers.push(await describeAs(id, `d${step}`));
      }
      // La première est épinglée, la deuxième cède sa place à la cinquième.
      expect(answers.slice(0, 4).flatMap(({ warnings }) => warnings)).toEqual(
        [],
      );
      expect(answers[4].warnings).toEqual([
        expect.stringMatching(/^1 older AI change can no longer be undone/),
      ]);
      const { interventions } = await call('history', { chronicleId });
      const canUndo = interventions.map((row: any) => row.canUndo);
      expect(canUndo).toEqual([true, true, true, false, true]);
      const listed = await h.module
        .get(InterventionHistory)
        .listForUser(h.users.alice);
      expect(listed.map((row) => row.canUndo)).toEqual([
        true,
        false,
        false,
        false,
        false,
      ]);
      for (const [index, row] of interventions.entries()) {
        const undone = await call('undo', {
          chronicleId,
          toInterventionId: row.id,
          includeLater: true,
        });
        expect(undone.error?.code).toBe(
          canUndo[index] ? undefined : 'UNDO_EXPIRED',
        );
      }
    });

    it('refuses a write rather than dropping a pinned snapshot', async () => {
      const id = await add(60);
      await describeAs(id, 'one');
      await describeAs(id, 'two');
      const [{ size }] = await h.db.query(
        'SELECT MAX(LENGTH(snapshot)) AS size FROM mcp_interventions',
      );
      const args = { ids: [`desk-${await add(60)}`] };
      const { confirmationTicket } = await call('delete_chronicles', args);
      process.env.MCP_MAX_SNAPSHOT_BYTES = String(Math.ceil(size * 2.2));
      // Reste la place de deux : la première du jour et la suppression.
      const gone = await done('delete_chronicles', {
        ...args,
        confirmationTicket,
      });
      expect(gone.warnings[0]).toMatch(/can no longer be undone/);
      const refused = await call('edit_chronicle', {
        chronicleId: `desk-${id}`,
        set: { description: 'three' },
      });
      expect(refused.error.code).toBe('UNDO_STORAGE_FULL');
      await done('undo', { chronicleId: args.ids[0] });
    });
  });

  describe('undoing a creation', () => {
    it('asks once anything followed, or for another application', async () => {
      const make = async () =>
        (await done('create_chronicle', creation())).id as string;
      const rogue = { ...alice, clientId: 'rogue', clientName: 'Rogue' };

      // Aussitôt, par la même application : son propre brouillon.
      const draft = await make();
      expect(await done('undo', { chronicleId: draft })).toMatchObject({
        inTrash: true,
      });

      const other = await make();
      const [{ undoNeedsConfirmation }] = (
        await call('history', { chronicleId: other }, rogue)
      ).interventions;
      expect(undoNeedsConfirmation).toBe(true);
      expect((await call('undo', { chronicleId: other }, rogue)).status).toBe(
        'confirmation_required',
      );

      const worked = await make();
      await done('add_readings', {
        chronicleId: worked,
        readings: [{ time: '2026-12-14 10:30', observable: 'Debout' }],
      });
      const [, first] = (await call('history', { chronicleId: worked }))
        .interventions;
      expect(first.undoNeedsConfirmation).toBe(true);
      const asked = await call('undo', {
        chronicleId: worked,
        toInterventionId: first.id,
        includeLater: true,
      });
      expect(asked.status).toBe('confirmation_required');
      expect(asked.sayToUser).toContain('to the trash?');
      // Pas à pas, la dernière marche demande aussi.
      await done('undo', { chronicleId: worked });
      expect((await call('undo', { chronicleId: worked })).status).toBe(
        'confirmation_required',
      );

      const old = await make();
      await age(31 * MINUTE);
      expect((await call('undo', { chronicleId: old })).status).toBe(
        'confirmation_required',
      );
    });
  });

  describe('undoing what filled a chronicle', () => {
    const fill = (chronicleId: string, count: number) =>
      done('add_readings', {
        chronicleId,
        readings: Array.from({ length: count }, (_, index) => ({
          time: `2026-12-14 09:0${1 + Math.floor((30 + index) / 60)}:${String(
            (30 + index) % 60,
          ).padStart(2, '0')}`,
          observable: 'Appel',
        })),
      });

    it('asks when going far back would empty it, and gives it all back', async () => {
      const id = await add(1);
      const chronicleId = `desk-${id}`;
      const filled = await fill(chronicleId, 200);
      await describeAs(id, 'later');
      await age(DAY);
      const args = {
        chronicleId,
        toInterventionId: filled.interventionId,
        includeLater: true,
      };
      const asked = await call('undo', args);
      expect(asked.status).toBe('confirmation_required');
      expect(asked.sayToUser).toContain('This removes most of its content.');
      expect(asked.sayToUser).toContain('It had 201 readings');
      expect(await data(id)).toHaveLength(201);

      const { confirmationTicket } = asked;
      const emptied = await done('undo', { ...args, confirmationTicket });
      expect(await data(id)).toHaveLength(1);
      // Le chemin du retour tient malgré une rafale d'écritures.
      for (let step = 0; step < 31; step++) await describeAs(id, `d${step}`);
      await done('undo', {
        chronicleId,
        toInterventionId: emptied.interventionId,
        includeLater: true,
      });
      expect(await data(id)).toHaveLength(201);
    });

    it('does not ask to take back what was just added', async () => {
      const id = await add(1);
      const chronicleId = `desk-${id}`;
      await fill(chronicleId, 60);
      await done('undo', { chronicleId });
      expect(await data(id)).toHaveLength(1);
    });

    it('asks nothing of the user who undoes from ActoGraph', async () => {
      const id = await add(1);
      const filled = await fill(`desk-${id}`, 60);
      await age(DAY);
      await h.module
        .get(Undoer)
        .undoAsUser(
          alice.userId,
          parseInterventionId('desktop', filled.interventionId),
        );
      expect(await data(id)).toHaveLength(1);
    });
  });

  describe('display work of the user', () => {
    /** Couleur, frise et vue réglées dans l'application. */
    const setByHand = async (id: number) => {
      const { items, meta } = await tools().stored(id);
      items[0].graphPreferences = { color: '#123456', displayMode: 'frieze' };
      items[0].children[0].graphPreferences = { color: '#654321' };
      const view = { ...meta, graphFriezeHeight: 60, uiScale: 1.3 };
      await h.db.query(
        `UPDATE protocols SET items = '${JSON.stringify(
          items,
        )}' WHERE "observationId" = ${id}`,
      );
      await h.db.query(
        `UPDATE observations SET meta = '${JSON.stringify(
          view,
        )}' WHERE id = ${id}`,
      );
      return { items, meta: view };
    };

    it('stays when what is undone did not touch the display', async () => {
      const id = await add(10);
      const chronicleId = `desk-${id}`;
      const before = await tools().stored(id);
      await done('add_readings', {
        chronicleId,
        onUnknownObservable: 'add',
        readings: [
          {
            time: '2026-12-14 09:03',
            observable: 'Accroupi',
            category: 'Posture',
          },
        ],
      });
      await done('edit_readings', {
        chronicleId,
        operations: [{ op: 'delete', select: { observable: 'Alarme' } }],
      });
      const shown = await setByHand(id);
      const undone = await done('undo', { chronicleId });
      expect(undone.displayChangesReverted).toBeUndefined();
      expect(await tools().stored(id)).toMatchObject(shown);
      expect(await data(id)).toHaveLength(11);
      // Refaire, puis tout défaire : l'affichage reste.
      await done('undo', {
        chronicleId,
        toInterventionId: undone.interventionId,
      });
      expect(await tools().stored(id)).toMatchObject(shown);
      await done('undo', { chronicleId });
      await done('undo', { chronicleId });
      const after = await tools().stored(id);
      expect(after.readings).toEqual(before.readings);
      expect(after.meta).toEqual(shown.meta);
      expect(after.items[0]).toMatchObject({
        graphPreferences: { color: '#123456', displayMode: 'frieze' },
      });
      expect(after.items[0].children.map((item: any) => item.name)).toEqual(
        NAMES.slice(0, 3),
      );
    });

    it('no longer targets a group that the undo takes away', async () => {
      const id = await add(10);
      const chronicleId = `desk-${id}`;
      await done('add_readings', {
        chronicleId,
        onUnknownObservable: 'add',
        newCategories: [{ category: 'Lieu', kind: 'state', group: 'Milieu' }],
        protocolBasis: GIVEN,
        readings: [
          { time: '2026-12-14 09:03', observable: 'Magasin', category: 'Lieu' },
        ],
      });
      // L'utilisateur dessine ensuite les postures derrière ce groupe.
      const { items } = await tools().stored(id);
      items[0].graphPreferences = {
        displayMode: 'background',
        supportGroupName: 'Milieu',
      };
      items[1].graphPreferences = { color: '#123456' };
      await h.db.query(
        `UPDATE protocols SET items = '${JSON.stringify(
          items,
        )}' WHERE "observationId" = ${id}`,
      );
      await done('undo', { chronicleId });
      const after = await tools().stored(id);
      expect(after.items).toHaveLength(2);
      expect(JSON.stringify(after)).not.toContain('Milieu');
      expect(after.items[1].graphPreferences).toEqual({ color: '#123456' });
    });

    it('brings back groups, their order, titles and targets, then redoes', async () => {
      const base = seed(10);
      const items = (base.items as any[]).map((item, index) => ({
        ...item,
        meta: { group: `G${index}` },
      }));
      items[1].graphPreferences = {
        displayMode: 'verticalLine',
        supportGroupName: 'G0',
      };
      const id = await h.addChronicle('alice', {
        ...base,
        meta: {
          ...base.meta,
          categoryGroups: [
            { name: 'G1', showTitle: false },
            { name: 'G0', showTitle: true },
          ],
        },
        items,
      });
      const chronicleId = `desk-${id}`;
      const states = [await tools().stored(id)];
      for (const operation of [
        { op: 'editGroup', group: 'G0', to: 'Corps', position: 0 },
        { op: 'editGroup', group: 'G1', showTitle: true },
        { op: 'removeGroup', group: 'Corps' },
      ]) {
        await done('edit_protocol', { chronicleId, operations: [operation] });
        states.push(await tools().stored(id));
      }
      for (const state of states.slice(0, -1).reverse()) {
        await done('undo', { chronicleId });
        expect(await tools().stored(id)).toEqual(state);
      }
      // Annuler la dernière annulation refait le premier changement.
      const { interventions } = await call('history', { chronicleId });
      await done('undo', {
        chronicleId,
        toInterventionId: interventions[0].id,
      });
      expect(await tools().stored(id)).toEqual(states[1]);
    });

    it('goes back with a protocol change, which is said, and comes back', async () => {
      const id = await add(10);
      const chronicleId = `desk-${id}`;
      const before = await tools().stored(id);
      await done('edit_protocol', {
        chronicleId,
        operations: [{ op: 'rename', observable: 'Alarme', to: 'Sonnerie' }],
      });
      const shown = await setByHand(id);
      const undone = await done('undo', { chronicleId });
      expect(undone).toMatchObject({
        displayChangesReverted: true,
        displayNote: expect.stringContaining(undone.interventionId),
      });
      expect(await tools().stored(id)).toEqual(before);
      await done('undo', {
        chronicleId,
        toInterventionId: undone.interventionId,
      });
      expect(await tools().stored(id)).toMatchObject(shown);
    });

    it('goes back with a change of type', async () => {
      const id = await add(10);
      const chronicleId = `desk-${id}`;
      const before = await tools().stored(id);
      await done('edit_chronicle', { chronicleId, set: { type: 'parcours' } });
      await setByHand(id);
      expect(await done('undo', { chronicleId })).toMatchObject({
        displayChangesReverted: true,
      });
      expect(await tools().stored(id)).toEqual(before);
    });
  });

  describe('requestId', () => {
    const requestId = 'note-0001';

    it('refuses another body under the same id, and writes nothing', async () => {
      const id = await add(5);
      const chronicleId = `desk-${id}`;
      const row = (time: string) => ({
        time: `2026-12-14 ${time}`,
        observable: 'Debout',
      });
      const requests: Array<[string, any, any]> = [
        [
          'create_chronicle',
          creation({ requestId }),
          creation({ requestId, name: 'Another' }),
        ],
        [
          'add_readings',
          { chronicleId, readings: [row('09:02')], requestId: 'add-00001' },
          {
            chronicleId,
            readings: [row('09:03'), row('09:04')],
            requestId: 'add-00001',
          },
        ],
        [
          'edit_readings',
          {
            chronicleId,
            operations: [{ op: 'shift', select: {}, by: '+1min' }],
            requestId: 'edit-0001',
          },
          {
            chronicleId,
            operations: [{ op: 'delete', select: { observable: 'Assis' } }],
            requestId: 'edit-0001',
          },
        ],
      ];
      for (const [tool, first, other] of requests) {
        const answer = await done(tool, first);
        const before = await tools().everything();
        const refused = await call(tool, other);
        expect(refused.error.code).toBe('REQUEST_ID_REUSED');
        // Le même envoi, clés dans un autre ordre, reste un nouvel essai.
        const again = Object.fromEntries(Object.entries(first).reverse());
        expect(await call(tool, again)).toMatchObject({
          replayed: true,
          interventionId: answer.interventionId,
        });
        expect(await tools().everything()).toEqual(before);
      }
      // Même quand la réponse d'alors a été purgée avec sa photographie.
      await h.db.query('UPDATE mcp_interventions SET snapshot = NULL');
      const [tool, first, other] = requests[1];
      expect((await call(tool, other)).error.code).toBe('REQUEST_ID_REUSED');
      expect(await call(tool, first)).toMatchObject({ replayed: true });
    });

    it('makes a lost undo safe to retry', async () => {
      const id = await add(1);
      const chronicleId = `desk-${id}`;
      await describeAs(id, 'one');
      await describeAs(id, 'two');
      const first = await done('undo', { chronicleId, requestId });
      const { message, replayed, ...again } = await done('undo', {
        chronicleId,
        requestId,
      });
      expect(replayed).toBe(true);
      expect(message).toContain('nothing more was undone');
      expect(again).toEqual(first);
      expect(await descriptionOf(id)).toBe('one');
      expect(
        (await call('undo', { chronicleId, requestId, includeLater: true }))
          .error.code,
      ).toBe('REQUEST_ID_REUSED');
      // L'annulation reste une annulation : elle se refait, et on remonte encore.
      await done('undo', {
        chronicleId,
        toInterventionId: first.interventionId,
      });
      expect(await descriptionOf(id)).toBe('two');
      expect(await done('undo', { chronicleId, requestId })).toMatchObject({
        replayed: true,
        message: expect.stringContaining('undone since'),
      });
      expect(await descriptionOf(id)).toBe('two');
    });
  });

  it('counts dry runs in the hourly rate of the website', async () => {
    process.env.MCP_MAX_WRITES_PER_HOUR = '3';
    const id = await add(1);
    const attempt = (door: 'desktop' | 'web', dryRun = true) =>
      call(
        'edit_chronicle',
        {
          chronicleId: `${door === 'web' ? 'web' : 'desk'}-${id}`,
          set: { description: String(Math.random()) },
          dryRun,
        },
        { ...alice, door },
      );
    for (let step = 0; step < 4; step++) {
      expect((await attempt('desktop')).status).toBe('dry_run');
    }
    await attempt('web', false);
    await attempt('web');
    await attempt('web');
    for (const dryRun of [true, false]) {
      const { error } = await attempt('web', dryRun);
      expect(error.code).toBe('LIMIT_REACHED');
      expect(Date.parse(error.details.retryAt)).toBeGreaterThan(Date.now());
    }
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 61 * MINUTE);
    expect((await attempt('web')).status).toBe('dry_run');
  });

  describe('retention', () => {
    const clean = () => h.module.get(RetentionJob).run();
    const trash = async (ids: string[]) => {
      const { confirmationTicket } = await call('delete_chronicles', { ids });
      await done('delete_chronicles', { ids, confirmationTicket });
    };
    const longAgo = async (days: number, id: number) => {
      const at = Date.now() - days * DAY;
      const text = new Date(at).toISOString().slice(0, 19).replace('T', ' ');
      await age(days * DAY, `"observationId" = ${id}`);
      await h.db.query(
        `UPDATE observations SET "deletedAt" = '${text}' WHERE id = ${id} AND "deletedAt" IS NOT NULL`,
      );
    };

    it('does nothing without interventions', async () => {
      const id = await add(3);
      await h.db.query(
        `UPDATE observations SET "deletedAt" = '2020-01-01 00:00:00' WHERE id = ${id}`,
      );
      const before = await tools().everything();
      await clean();
      expect(await tools().everything()).toEqual(before);
    });

    it('erases what the AI put in the trash 30 days ago, and nothing else', async () => {
      const [old, recent, byHand, restored, untouched] = [
        await add(600),
        await add(3),
        await add(3),
        await add(3),
        await add(3),
      ];
      await describeAs(byHand, 'AI');
      await trash([old, recent, restored].map((id) => `desk-${id}`));
      await done('undo', { chronicleId: `desk-${restored}` });
      await h.db.query(
        `UPDATE observations SET "deletedAt" = '2020-01-01 00:00:00' WHERE id = ${byHand}`,
      );
      await longAgo(31, old);
      await longAgo(29, recent);
      await longAgo(31, restored);
      // Une écriture de l'IA, entre-temps, n'efface pas la trace.
      await describeAs(untouched, 'AI');
      await clean();

      for (const table of [
        'observations',
        'readings',
        'protocols',
        'activity-graphs',
        'mcp_interventions',
      ]) {
        expect([table, await rowsOf(table, old)]).toEqual([table, 0]);
      }
      expect(await rowsOf('readings', recent)).toBe(5);
      expect(await rowsOf('readings', byHand)).toBe(5);
      expect(await rowsOf('mcp_interventions', restored)).toBe(0);
      expect(await data(restored)).toHaveLength(3);
      // Supprimée à la main : la trace reste, le contenu copié s'en va.
      expect(
        await h.db.query(
          `SELECT snapshot FROM mcp_interventions WHERE "observationId" = ${byHand}`,
        ),
      ).toEqual([{ snapshot: null }]);
      await done('undo', { chronicleId: `desk-${recent}` });
      expect(await data(recent)).toHaveLength(3);
      await done('undo', { chronicleId: `desk-${untouched}` });
    });

    it('forgets old interventions of an account that turned AI access off', async () => {
      const id = await add(3);
      await describeAs(id, 'AI');
      await h.db.query('UPDATE mcp_settings SET enabled = false');
      await age(31 * DAY);
      await clean();
      expect(await rowsOf('mcp_interventions', id)).toBe(0);
      expect(await descriptionOf(id)).toBe('AI');
    });

    it('counts trashed creations until they are erased', async () => {
      process.env.MCP_MAX_CREATIONS_PER_DAY = '2';
      const make = () => call('create_chronicle', creation());
      const ids: number[] = [];
      for (let step = 0; step < 2; step++) {
        const { id } = await make();
        ids.push(Number(id.split('-')[1]));
        await done('undo', { chronicleId: id });
      }
      for (const id of ids) await longAgo(2, id);
      const refused = await make();
      expect(refused.error.code).toBe('LIMIT_REACHED');
      expect(refused.error.message).toContain('still in the trash');
      for (const id of ids) await longAgo(29, id);
      await clean();
      expect((await make()).status).toBe('done');
    });
  });
});
