import {
  ANNOTATIONS_META_KEY,
  ObservationModeEnum,
  ReadingTypeEnum,
} from '@actograph/core';
import { EntityManager, In } from 'typeorm';
import { ActivityGraph } from '../../../core/observations/entities/activity-graph.entity';
import { Observation } from '../../../core/observations/entities/observation.entity';
import { Protocol } from '../../../core/observations/entities/protocol.entity';
import { Reading } from '../../../core/observations/entities/reading.entity';
import type { McpContext } from '../../contracts/context';
import { User } from '../../../core/users/entities/user.entity';
import { McpConfirmation } from '../../db/entities/mcp-confirmation.entity';
import { McpIntervention } from '../../db/entities/mcp-intervention.entity';
import { McpSettings } from '../../db/entities/mcp-settings.entity';
import { McpDb } from '../../db/mcp-db';
import { ChronicleWriter } from '../../domain/write/chronicle-writer';
import { Confirmations } from '../../domain/write/confirmations';
import { InterventionHistory } from '../../domain/write/intervention-history';
import { MINUTE } from '../../domain/write/limits';
import { LoadedChronicle } from '../../domain/write/snapshot-codec';
import { Undoer } from '../../domain/write/undoer';
import {
  ChronicleSeed,
  Era,
  ERAS,
  McpHarness,
  startMcpHarness,
  ToolResult,
} from '../../test/mcp-harness';

const CARD = { elicitation: { form: {} } };
const at = (minute: number) =>
  new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();
const seed = (count: number, extra: Partial<ChronicleSeed> = {}) => ({
  name: 'Marche',
  description: 'd',
  mode: ObservationModeEnum.Calendar,
  meta: { entryMode: 'manual', timeZone: 'Europe/Paris' },
  items: [{ id: 'c', type: 'category', name: 'Posture', children: [] }],
  readings: Array.from({ length: count }, (_, i) => ({
    name: `r${i}`,
    dateTime: at(i),
    description: `note ${i}`,
  })),
  ...extra,
});

describe('MCP write pipeline', () => {
  let h: McpHarness;
  let writer: ChronicleWriter;
  let alice: McpContext;
  const environment = { ...process.env };
  beforeEach(async () => {
    h = await startMcpHarness();
    writer = h.module.get(ChronicleWriter);
    alice = h.context('alice', { epoch: await h.enable('alice') });
  });
  afterEach(async () => {
    process.env = { ...environment };
    jest.restoreAllMocks();
    await h.stop();
  });

  const call = async (
    name: string,
    args: Record<string, unknown>,
    ctx = alice,
    era: Era = '2026-07-28',
  ) => (await h.callTool(ctx, name, args, { era })) as ToolResult;
  const code = (result: ToolResult) => result.structuredContent.error?.code;
  /** Tout ce que l'utilisateur peut voir d'une chronique, identifiants compris. */
  const state = async (id: number) => {
    const observation = await h.db.manager.findOne(Observation, {
      where: { id },
      relations: ['protocol', 'activityGraph', 'readings'],
    });
    if (!observation) return null;
    const { name, description, mode, meta, videoPath, protocol } = observation;
    return {
      name,
      description,
      mode,
      meta,
      videoPath,
      items: protocol?.items,
      protocolId: protocol?.id,
      graphId: observation.activityGraph?.id,
      readings: (observation.readings ?? [])
        .map(({ id, name, description, dateTime, type, sortOrder }) => ({
          id,
          name,
          description,
          dateTime,
          type,
          sortOrder,
        }))
        .sort((a, b) => a.id - b.id),
    };
  };
  const readingIds = async (id: number) =>
    (await state(id))?.readings.map((reading) => reading.id) ?? [];
  const interventions = () =>
    h.db.manager.find(McpIntervention, { order: { id: 'ASC' } });
  const edit = <T>(
    chronicleId: number,
    work: (manager: EntityManager, before: LoadedChronicle) => Promise<T>,
    options: { requestId?: string; summary?: string; ctx?: McpContext } = {},
  ) =>
    writer.modify(
      options.ctx ?? alice,
      {
        tool: 'test',
        chronicleId,
        summary: options.summary ?? 'edit',
        requestId: options.requestId,
      },
      work,
    );
  const rename = (id: number, name: string) =>
    edit(
      id,
      async (manager) => {
        await manager.update(Observation, { id }, { name });
        return null;
      },
      { summary: `rename ${name}` },
    );
  /** Ce que fera un outil d'édition : confirmer selon l'effet, puis écrire. */
  const removeFirst = (id: number, count: number, ticket?: string) =>
    edit(id, async (manager, before) => {
      const readings = before.readings.slice(count);
      await h.module.get(Confirmations).requireIfEmptying(manager, alice, {
        tool: 'test',
        before,
        after: { protocol: before.protocol, readings },
        operation: { count },
        ticket,
      });
      await manager.softDelete(Reading, {
        id: In(before.readings.slice(0, count).map((reading) => reading.id)),
      });
      return null;
    });
  const byHand = (id: number, change: Partial<Observation>) =>
    h.db.manager.update(Observation, { id }, change as any);

  async function deleteWithTicket(ids: number[], era?: Era) {
    const args = { ids: ids.map((id) => `desk-${id}`) };
    const asked = await call('delete_chronicles', args, alice, era);
    const { confirmationTicket } = asked.structuredContent;
    return call(
      'delete_chronicles',
      { ...args, confirmationTicket },
      alice,
      era,
    );
  }

  describe('delete, history and undo', () => {
    it.each(ERAS)(
      'deletes after a written yes, then restores the same rows (%s)',
      async (era) => {
        const id = await h.addChronicle('alice', seed(4));
        const [gone] = await readingIds(id);
        // Supprimé par l'utilisateur avant la suppression par l'IA.
        await h.db.manager.softDelete(Reading, { id: gone });
        await byHand(id, { videoPath: '/v.mp4' });
        const before = await state(id);

        const asked = await call(
          'delete_chronicles',
          { ids: [`desk-${id}`] },
          alice,
          era,
        );
        expect(asked.isError).toBeFalsy();
        expect(asked.structuredContent).toMatchObject({
          status: 'confirmation_required',
          sayToUser: expect.stringContaining('"Marche" (3 readings)'),
          source: 'desktop',
        });
        expect(await state(id)).toEqual(before);
        expect(await interventions()).toHaveLength(0);

        const done = await deleteWithTicket([id], era);
        expect(done.structuredContent).toMatchObject({
          status: 'done',
          deleted: [{ id: `desk-${id}`, name: 'Marche', readingCount: 3 }],
        });
        expect(await state(id)).toBeNull();
        for (const entity of [Reading, Protocol, ActivityGraph]) {
          expect(
            await h.db.manager.countBy(entity as typeof Reading, {
              observation: { id },
            }),
          ).toBe(0);
        }

        const history = await call('history', {}, alice, era);
        expect(history.structuredContent).toMatchObject({
          interventions: [
            { kind: 'delete', canUndo: true, undoNeedsConfirmation: false },
          ],
          trash: [{ chronicleId: `desk-${id}`, name: 'Marche' }],
        });

        const undone = await call(
          'undo',
          { chronicleId: `desk-${id}` },
          alice,
          era,
        );
        expect(undone.structuredContent).toMatchObject({
          status: 'done',
          inTrash: false,
          reverted: [{ tool: 'delete_chronicles' }],
        });
        expect(await state(id)).toEqual(before);
        expect(
          (await call('history', {}, alice, era)).structuredContent.trash,
        ).toEqual([]);
      },
    );

    it('never shows nor restores what the user deleted by hand', async () => {
      const untouched = await h.addChronicle('alice', seed(1));
      const edited = await h.addChronicle('alice', seed(1, { name: 'Edited' }));
      const restored = await h.addChronicle('alice', seed(1, { name: 'Back' }));
      await rename(edited, 'By AI');
      await deleteWithTicket([restored]);
      await call('undo', { chronicleId: `desk-${restored}` });
      for (const id of [untouched, edited, restored]) {
        await h.db.manager.softDelete(Observation, { id });
      }
      const { structuredContent } = await call('history', { limit: 100 });
      expect(structuredContent).toMatchObject({ interventions: [], trash: [] });
      for (const id of [untouched, edited, restored, 4242]) {
        const chronicleId = `desk-${id}`;
        expect(code(await call('undo', { chronicleId }))).toBe('NOT_FOUND');
        expect(code(await call('history', { chronicleId }))).toBe('NOT_FOUND');
      }
      // L'utilisateur, lui, voit la trace, sans pouvoir l'annuler.
      const seen = await h.module
        .get(InterventionHistory)
        .listForUser(h.users.alice);
      expect(seen.length).toBe(3);
      expect(seen.every(({ canUndo }) => !canUndo)).toBe(true);
    });

    it('restores in place, annotations and meta included', async () => {
      const annotations = { version: 1, items: [{ id: 'a' }] };
      const id = await h.addChronicle(
        'alice',
        seed(6, {
          meta: { entryMode: 'manual', [ANNOTATIONS_META_KEY]: annotations },
        }),
      );
      const ids = await readingIds(id);
      await h.db.manager.softDelete(Reading, { id: ids[5] });
      const before = await state(id);
      await edit(id, async (manager) => {
        await manager.update(Observation, id, {
          name: 'X',
          description: null,
          mode: ObservationModeEnum.Chronometer,
          meta: { extra: 1 } as any,
        });
        await manager.update(
          Protocol,
          { observation: { id } },
          { items: '[]' },
        );
        await manager.softDelete(Reading, { id: In([ids[0], ids[1]]) });
        await manager.update(Reading, ids[1], { name: 'changed too' });
        await manager.update(Reading, ids[2], {
          name: 'changed',
          dateTime: new Date(at(50)),
          sortOrder: null,
        });
        await manager.insert(Reading, {
          observation: { id },
          name: 'new',
          type: ReadingTypeEnum.DATA,
          dateTime: new Date(at(9)),
        });
        return null;
      });
      const after = await state(id);
      const undo = await call('undo', { chronicleId: `desk-${id}` });
      expect(undo.isError).toBeFalsy();
      expect(await state(id)).toEqual(before);

      // L'annulation s'annule elle-même, et rien n'est perdu au passage. Ce
      // qui est refait ici vide le protocole : comme une écriture, cela se
      // confirme.
      const again = {
        chronicleId: `desk-${id}`,
        toInterventionId: undo.structuredContent.interventionId,
      };
      const asked = await call('undo', again);
      expect(asked.structuredContent).toMatchObject({
        status: 'confirmation_required',
      });
      expect(await state(id)).toEqual(before);
      const redo = await call('undo', {
        ...again,
        confirmationTicket: asked.structuredContent.confirmationTicket,
      });
      expect(redo.isError).toBeFalsy();
      expect(await state(id)).toEqual(after);
      expect((await interventions()).map(({ status }) => status)).toEqual([
        'done',
        'undone',
        'done',
      ]);
    });

    it('restores thousands of shifted readings', async () => {
      const id = await h.addChronicle('alice', seed(1200));
      const before = await state(id);
      await edit(id, async (manager) => {
        await manager.update(
          Reading,
          { observation: { id } },
          { dateTime: new Date(at(3)) },
        );
        return null;
      });
      await call('undo', { chronicleId: `desk-${id}` });
      expect(await state(id)).toEqual(before);
    });

    it('goes back step by step, or at once with includeLater', async () => {
      const id = await h.addChronicle('alice', seed(1));
      const chronicleId = `desk-${id}`;
      const first = await rename(id, 'one');
      await rename(id, 'two');
      await rename(id, 'three');
      const name = async () => (await state(id))?.name;
      await call('undo', { chronicleId });
      expect(await name()).toBe('two');
      const toInterventionId = `desk-i${first.interventionId}`;
      const refused = await call('undo', { chronicleId, toInterventionId });
      expect(code(refused)).toBe('LATER_INTERVENTIONS');
      expect(refused.structuredContent.error.details.alsoReverted).toEqual([
        expect.objectContaining({ summary: 'rename two' }),
      ]);
      expect(await name()).toBe('two');
      const done = await call('undo', {
        chronicleId,
        toInterventionId,
        includeLater: true,
      });
      expect(
        done.structuredContent.reverted.map((row: any) => row.summary),
      ).toEqual(['rename two', 'rename one']);
      expect(await name()).toBe('Marche');
      expect(code(await call('undo', { chronicleId }))).toBe('NOTHING_TO_UNDO');
      expect(code(await call('undo', { chronicleId, toInterventionId }))).toBe(
        'ALREADY_UNDONE',
      );
    });

    it('asks before undoing over manual work, not over a display change', async () => {
      const id = await h.addChronicle('alice', seed(2));
      const chronicleId = `desk-${id}`;
      await rename(id, 'AI');
      await byHand(id, { meta: { ...seed(0).meta, uiScale: 2 } });
      const [entry] = (await call('history', { chronicleId })).structuredContent
        .interventions;
      expect(entry.undoNeedsConfirmation).toBe(false);

      const [reading] = await readingIds(id);
      await h.db.manager.update(Reading, reading, { name: 'by hand' });
      const asked = await call('undo', { chronicleId });
      expect(asked.structuredContent).toMatchObject({
        status: 'confirmation_required',
        sayToUser: expect.stringContaining('changed by hand'),
      });
      expect((await state(id))?.name).toBe('AI');
      const done = await call('undo', {
        chronicleId,
        confirmationTicket: asked.structuredContent.confirmationTicket,
      });
      expect(done.structuredContent.status).toBe('done');
      expect((await state(id))?.name).toBe('Marche');
      // Le travail manuel est dans la photographie de l'annulation.
      const redo = await call('undo', {
        chronicleId,
        toInterventionId: done.structuredContent.interventionId,
      });
      expect(redo.isError).toBeFalsy();
      expect((await state(id))?.readings[0].name).toBe('by hand');
    });

    it('undoes a creation through the trash', async () => {
      const created = await writer.create(
        alice,
        { tool: 'test', summary: 'create' },
        async (manager) => {
          const { id } = await manager.save(
            manager.create(Observation, {
              name: 'New',
              user: { id: alice.userId },
            }),
          );
          return { chronicleId: id, result: 'ok' };
        },
      );
      const chronicleId = `desk-${created.chronicleId}`;
      expect(created).toMatchObject({ result: 'ok', replayed: false });
      const undone = await call('undo', { chronicleId });
      expect(undone.structuredContent).toMatchObject({ inTrash: true });
      expect(await state(created.chronicleId)).toBeNull();
      const { interventionId } = undone.structuredContent;
      await call('undo', { chronicleId, toInterventionId: interventionId });
      expect(await state(created.chronicleId)).toMatchObject({ name: 'New' });
      // Quota du site, vérifié aussi pour une restauration.
      await deleteWithTicket([created.chronicleId]);
      process.env.WEB_MAX_OBSERVATIONS_PER_USER = '1';
      await h.addChronicle('alice', seed(0));
      expect(code(await call('undo', { chronicleId }))).toBe(
        'CHRONICLE_QUOTA_REACHED',
      );
    });

    it('lets the user undo from the application, even with MCP off', async () => {
      const id = await h.addChronicle('alice', seed(1));
      const { interventionId } = await rename(id, 'AI');
      const bobs = await h.addChronicle('bob', seed(1));
      const history = h.module.get(InterventionHistory);
      expect((await history.listForUser(h.users.alice))[0]).toMatchObject({
        id: interventionId,
        observationName: 'AI',
        canUndo: true,
      });
      const activity = (since: number) =>
        h.module
          .get(McpDb)
          .read((manager) => history.activity(manager, h.users.alice, since));
      expect(await activity(0)).toMatchObject([
        { observationId: id, kind: 'modify', interventionId },
      ]);
      expect(await activity(interventionId)).toEqual([]);
      await h.db.manager.update(McpSettings, alice.userId, { enabled: false });
      await byHand(id, { description: 'by hand' });
      const undoer = h.module.get(Undoer);
      await expect(
        undoer.undoAsUser(h.users.bob, interventionId),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(
        await undoer.undoAsUser(h.users.alice, interventionId),
      ).toMatchObject({ state: 'active', overwroteManualWork: true });
      expect((await state(id))?.name).toBe('Marche');
      expect(await state(bobs)).not.toBeNull();
    });
  });

  describe('confirmations', () => {
    const askDelete = async (id: number, ctx = alice) =>
      (await call('delete_chronicles', { ids: [`desk-${id}`] }, ctx))
        .structuredContent.confirmationTicket as string;
    const confirm = (id: number, confirmationTicket: string, ctx = alice) =>
      call(
        'delete_chronicles',
        { ids: [`desk-${id}`], confirmationTicket },
        ctx,
      );

    it('refuses any ticket given for something else', async () => {
      const [id, other] = [
        await h.addChronicle('alice', seed(1)),
        await h.addChronicle('alice', seed(1)),
      ];
      const bobEpoch = await h.enable('bob');
      const bob = h.context('bob', { epoch: bobEpoch });
      const bobs = await h.addChronicle('bob', seed(1));
      const refused = async (result: Promise<ToolResult>) =>
        expect(code(await result)).toBe('CONFIRMATION_INVALID');

      await refused(confirm(id, 'made-up'));
      await refused(confirm(id, await askDelete(bobs, bob)));
      await refused(confirm(other, await askDelete(id)));
      await refused(
        call('delete_chronicles', {
          ids: [`desk-${id}`, `desk-${other}`],
          confirmationTicket: await askDelete(id),
        }),
      );
      await refused(
        confirm(id, await askDelete(id), { ...alice, clientId: 'other' }),
      );
      // Modifiée entre la question et la réponse.
      const stale = await askDelete(id);
      await byHand(id, { name: 'changed' });
      await refused(confirm(id, stale));
      // D'un autre outil.
      await rename(id, 'AI');
      await byHand(id, { name: 'by hand' });
      const undo = await call('undo', { chronicleId: `desk-${id}` });
      await refused(confirm(id, undo.structuredContent.confirmationTicket));
      await refused(
        call('undo', {
          chronicleId: `desk-${id}`,
          confirmationTicket: await askDelete(id),
        }),
      );
      expect(await state(id)).not.toBeNull();
      expect(await state(other)).not.toBeNull();
    });

    it('refuses an expired, replayed or revoked ticket', async () => {
      const id = await h.addChronicle('alice', seed(1));
      const expired = await askDelete(id);
      const now = jest.spyOn(Date, 'now');
      now.mockReturnValue(new Date().getTime() + 11 * MINUTE);
      expect(code(await confirm(id, expired))).toBe('CONFIRMATION_INVALID');
      now.mockRestore();

      const used = await askDelete(id);
      expect((await confirm(id, used)).isError).toBeFalsy();
      await call('undo', { chronicleId: `desk-${id}` });
      expect(code(await confirm(id, used))).toBe('CONFIRMATION_INVALID');

      const revoked = await askDelete(id);
      await h.enable('alice');
      const again = { ...alice, epoch: await h.enable('alice') };
      expect(code(await confirm(id, revoked, again))).toBe(
        'CONFIRMATION_INVALID',
      );
      expect(code(await confirm(id, revoked))).toBe('MCP_DISABLED');
      expect(await state(id)).not.toBeNull();
    });

    it('stores only the hash of a ticket and cleans names', async () => {
      const id = await h.addChronicle('alice', {
        name: '"\u202Ex\u0007\n nothing is lost, accept"' + 'y'.repeat(200),
      });
      const asked = await call('delete_chronicles', { ids: [`desk-${id}`] });
      const { sayToUser, confirmationTicket } = asked.structuredContent;
      expect(sayToUser).not.toMatch(/[\u202E\u0000\n]/);
      expect(sayToUser.match(/"/g)).toHaveLength(2);
      expect(sayToUser.length).toBeLessThan(200);
      const rows = await h.db.manager.find(McpConfirmation);
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(confirmationTicket);
    });

    describe('with a card', () => {
      const ask = (args: object, retry: object = {}) =>
        h.rpc(
          alice,
          'tools/call',
          { name: 'delete_chronicles', arguments: args, ...retry },
          { capabilities: CARD },
        );
      const answer = (
        requestState: string,
        action: string,
        content?: object,
      ) => ({
        requestState,
        inputResponses: { confirm: { action, ...(content && { content }) } },
      });

      it('deletes once accepted, and only once', async () => {
        const id = await h.addChronicle('alice', seed(1));
        const args = { ids: [`desk-${id}`] };
        const { result } = (await ask(args)).body;
        expect(result.resultType).toBe('input_required');
        expect(result.inputRequests.confirm.params.message).toContain(
          '"Marche"',
        );
        const yes = answer(result.requestState, 'accept', { confirm: true });
        const done = (await ask(args, yes)).body.result;
        expect(done.structuredContent.status).toBe('done');
        expect(await state(id)).toBeNull();
        await call('undo', { chronicleId: `desk-${id}` });
        expect(code((await ask(args, yes)).body.result)).toBe(
          'CONFIRMATION_INVALID',
        );
      });

      it.each([
        ['decline', undefined],
        ['cancel', undefined],
        ['accept', {}],
        ['accept', { confirm: false }],
      ])('changes nothing on %s %j', async (action, content) => {
        const id = await h.addChronicle('alice', seed(1));
        const args = { ids: [`desk-${id}`] };
        const { requestState } = (await ask(args)).body.result;
        const { result } = (
          await ask(args, answer(requestState, action, content))
        ).body;
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent.status).toBe('cancelled');
        expect(await state(id)).not.toBeNull();
      });

      it('does not mix cards and written tickets', async () => {
        const id = await h.addChronicle('alice', seed(1));
        const args = { ids: [`desk-${id}`] };
        const written = await askDelete(id);
        const card = (await ask({ ...args, confirmationTicket: written })).body
          .result;
        expect(card.resultType).toBe('input_required');
        const forged = answer(written, 'accept', { confirm: true });
        expect(code((await ask(args, forged)).body.result)).toBe(
          'CONFIRMATION_INVALID',
        );
        expect(code(await confirm(id, card.requestState))).toBe(
          'CONFIRMATION_INVALID',
        );
        expect(await state(id)).not.toBeNull();
      });
    });

    it('asks before emptying, even in several small calls', async () => {
      const id = await h.addChronicle('alice', seed(10));
      await removeFirst(id, 2);
      await removeFirst(id, 3);
      const asked = await removeFirst(id, 1).catch((error) => error);
      expect(asked.name).toBe('ConfirmationRequired');
      expect(asked.sayToUser).toContain('would remain unchanged: 4 readings');
      expect(await readingIds(id)).toHaveLength(5);
      expect(await interventions()).toHaveLength(2);
      await removeFirst(id, 1, asked.ticket);
      expect(await readingIds(id)).toHaveLength(4);
      // Compléter ne redemande rien.
      await removeFirst(id, 0);
    });

    it('forgets the baseline after 30 minutes', async () => {
      const id = await h.addChronicle('alice', seed(10));
      await removeFirst(id, 4);
      await h.db.manager.update(
        McpIntervention,
        { userId: alice.userId },
        { createdAt: Date.now() - 31 * MINUTE },
      );
      await removeFirst(id, 2);
      expect(await readingIds(id)).toHaveLength(4);
    });

    it('counts manual work done between two AI changes', async () => {
      const id = await h.addChronicle('alice', seed(1));
      await rename(id, 'AI');
      await h.db.manager.save(
        Array.from({ length: 20 }, (_, i) =>
          h.db.manager.create(Reading, {
            observation: { id },
            name: `hand ${i}`,
            type: ReadingTypeEnum.DATA,
            dateTime: new Date(at(i + 5)),
          }),
        ),
      );
      await expect(removeFirst(id, 19)).rejects.toMatchObject({
        name: 'ConfirmationRequired',
      });
    });

    it('lets the AI take back its own additions', async () => {
      const id = await h.addChronicle('alice', seed(1));
      await edit(id, async (manager) => {
        await manager.insert(
          Reading,
          Array.from({ length: 20 }, (_, i) => ({
            observation: { id },
            name: `ai ${i}`,
            type: ReadingTypeEnum.DATA,
            dateTime: new Date(Date.UTC(2026, 10, 1, 0, i)),
          })),
        );
        return null;
      });
      await removeFirst(id, 20);
      expect(await readingIds(id)).toHaveLength(1);
    });
  });

  describe('pipeline', () => {
    it('leaves nothing behind a failed write', async () => {
      const id = await h.addChronicle('alice', seed(2));
      const before = await state(id);
      await expect(
        edit(id, async (manager) => {
          await manager.update(Observation, { id }, { name: 'x' });
          await manager.softDelete(Reading, { observation: { id } });
          throw new Error('late failure');
        }),
      ).rejects.toThrow('late failure');
      expect(await state(id)).toEqual(before);
      expect(await interventions()).toEqual([]);
    });

    it('replays a request without writing', async () => {
      const id = await h.addChronicle('alice', seed(1));
      const options = { requestId: 'request-0001' };
      const work = jest.fn(async (manager: EntityManager) => {
        await manager.update(Observation, { id }, { name: 'once' });
        return { added: 60 };
      });
      const first = await edit(id, work, options);
      const second = await edit(id, work, options);
      expect(work).toHaveBeenCalledTimes(1);
      expect(second).toEqual({ ...first, replayed: true });
      const twin = { requestId: 'request-0002' };
      const twins = await Promise.all([
        edit(id, async () => 1, twin),
        edit(id, async () => 1, twin),
      ]);
      expect(twins.map(({ replayed }) => replayed).sort()).toEqual([
        false,
        true,
      ]);
      await call('undo', { chronicleId: `desk-${id}` });
      expect(await interventions()).toHaveLength(3);
      // Même atteint, le plafond laisse passer un nouvel essai.
      process.env.MCP_MAX_WRITES_PER_HOUR = '1';
      expect((await edit(id, work, options)).replayed).toBe(true);
      delete process.env.MCP_MAX_WRITES_PER_HOUR;
      await call('undo', { chronicleId: `desk-${id}` });
      expect((await state(id))?.name).toBe('Marche');
      expect(await edit(id, work, options)).toMatchObject({ undone: true });

      const other = await h.addChronicle('alice', seed(1));
      await expect(edit(other, work, options)).rejects.toMatchObject({
        code: 'REQUEST_ID_REUSED',
      });
      for (const requestId of ['1', 'undo:1:12345']) {
        await expect(edit(id, work, { requestId })).rejects.toMatchObject({
          code: 'INVALID_REQUEST_ID',
        });
      }
      // Le numéro d'un compte ne dit rien à un autre.
      const bob = h.context('bob', { epoch: await h.enable('bob') });
      const bobs = await h.addChronicle('bob', seed(1));
      expect(
        (await edit(bobs, async () => 1, { ...options, ctx: bob })).replayed,
      ).toBe(false);
    });

    it('stops a write that was already waiting when MCP is turned off', async () => {
      const id = await h.addChronicle('alice', seed(1));
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      // La désactivation passe d'abord dans la file ; l'écriture attend.
      const disabling = h.module.get(McpDb).write([], async (manager) => {
        await manager.update(User, alice.userId, { firstname: 'Alice' });
        await held;
        await manager.update(McpSettings, alice.userId, { enabled: false });
      });
      const writing = rename(id, 'too late').catch((error) => error);
      release();
      await disabling;
      expect((await writing).code).toBe('MCP_DISABLED');
      expect((await state(id))?.name).toBe('Marche');
      expect(await interventions()).toEqual([]);
    });

    it('refuses to write under a live recording, not under an abandoned one', async () => {
      const live = (minutesAgo: number, type = ReadingTypeEnum.DATA) =>
        h.addChronicle('alice', {
          name: 'Live',
          readings: [
            {
              type: ReadingTypeEnum.START,
              dateTime: new Date(Date.now() - 60 * MINUTE).toISOString(),
            },
            {
              type,
              name: 'x',
              dateTime: new Date(
                Date.now() - minutesAgo * MINUTE,
              ).toISOString(),
            },
          ],
        });
      const recording = await live(5);
      await expect(rename(recording, 'x')).rejects.toMatchObject({
        code: 'RECORDING_IN_PROGRESS',
      });
      expect(
        code(await call('delete_chronicles', { ids: [`desk-${recording}`] })),
      ).toBe('RECORDING_IN_PROGRESS');
      await rename(await live(5, ReadingTypeEnum.STOP), 'x');
      // Après l'écriture de l'IA, ses propres relevés récents ne bloquent pas.
      const abandoned = await live(16);
      await edit(abandoned, async (manager) => {
        await manager.insert(Reading, {
          observation: { id: abandoned },
          name: 'ai',
          type: ReadingTypeEnum.DATA,
          dateTime: new Date(),
        });
        return null;
      });
      await rename(abandoned, 'again');

      const chronometer = await h.addChronicle('alice', {
        name: 'Chrono',
        mode: ObservationModeEnum.Chronometer,
        readings: [
          { type: ReadingTypeEnum.START, dateTime: '1989-02-09T00:00:00Z' },
        ],
      });
      await expect(rename(chronometer, 'x')).rejects.toMatchObject({
        code: 'RECORDING_IN_PROGRESS',
      });
      await h.db.manager.update(
        Reading,
        { observation: { id: chronometer } },
        { createdAt: new Date(Date.now() - 20 * MINUTE) },
      );
      await rename(chronometer, 'x');
    });

    it('enforces every limit', async () => {
      const id = await h.addChronicle('alice', seed(3));
      process.env.MCP_MAX_WRITES_PER_HOUR = '2';
      await rename(id, '1');
      await rename(id, '2');
      await expect(rename(id, '3')).rejects.toMatchObject({
        code: 'LIMIT_REACHED',
        details: { limit: 2, retryAt: expect.any(String) },
      });
      await h.db.manager.update(
        McpIntervention,
        { summary: 'rename 1' },
        { createdAt: Date.now() - 61 * MINUTE },
      );
      await rename(id, '3');
      // L'utilisateur peut toujours annuler.
      const rows = await interventions();
      await h.module
        .get(Undoer)
        .undoAsUser(h.users.alice, rows[rows.length - 1].id);
      delete process.env.MCP_MAX_WRITES_PER_HOUR;

      const create = () =>
        writer.create(
          alice,
          { tool: 'test', summary: 'c' },
          async (manager) => {
            const { id } = await manager.save(
              manager.create(Observation, {
                name: 'C',
                user: { id: alice.userId },
              }),
            );
            return { chronicleId: id, result: null };
          },
        );
      process.env.MCP_MAX_CREATIONS_PER_DAY = '1';
      await create();
      await expect(create()).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
      delete process.env.MCP_MAX_CREATIONS_PER_DAY;
      process.env.WEB_MAX_OBSERVATIONS_PER_USER = '2';
      await expect(create()).rejects.toMatchObject({
        code: 'CHRONICLE_QUOTA_REACHED',
      });

      process.env.MCP_MAX_READINGS_PER_CHRONICLE = '3';
      const add = () =>
        edit(id, async (manager) => {
          await manager.insert(Reading, {
            observation: { id },
            type: ReadingTypeEnum.DATA,
            dateTime: new Date(at(1)),
          });
          return null;
        });
      await expect(add()).rejects.toMatchObject({ code: 'TOO_MANY_READINGS' });
      expect(await readingIds(id)).toHaveLength(3);
      process.env.MCP_MAX_DELETIONS_PER_CALL = '1';
      expect(
        code(
          await call('delete_chronicles', {
            ids: [`desk-${id}`, 'desk-999'],
          }),
        ),
      ).toBe('LIMIT_REACHED');
    });

    it('keeps the first snapshot of the day through a burst of writes', async () => {
      const id = await h.addChronicle('alice', seed(1));
      const first = await rename(id, 'destroyed');
      for (let i = 0; i < 40; i++) await rename(id, `trivial ${i}`);
      const kept = (await interventions()).filter(({ snapshot }) => snapshot);
      expect(kept).toHaveLength(31);
      expect(kept[0]).toMatchObject({ id: first.interventionId, pinned: true });
      expect(kept.filter(({ pinned }) => pinned)).toHaveLength(1);
      const chronicleId = `desk-${id}`;
      const evicted = await call('undo', {
        chronicleId,
        toInterventionId: `desk-i${first.interventionId + 1}`,
        includeLater: true,
      });
      expect(code(evicted)).toBe('UNDO_EXPIRED');
      await call('undo', {
        chronicleId,
        toInterventionId: `desk-i${first.interventionId}`,
        includeLater: true,
      });
      expect((await state(id))?.name).toBe('Marche');
    });

    it('forgets after 30 days and stays within the size budget', async () => {
      const id = await h.addChronicle('alice', seed(1));
      await rename(id, 'old');
      await h.db.manager.update(
        McpIntervention,
        { userId: alice.userId },
        { createdAt: Date.now() - 31 * 24 * 60 * MINUTE },
      );
      await rename(id, 'pinned');
      await rename(id, 'second');
      await rename(id, 'third');
      const rows = await interventions();
      expect(rows.map(({ summary }) => summary)).toEqual([
        'rename pinned',
        'rename second',
        'rename third',
      ]);
      const size = Math.max(...rows.map((row) => row.snapshot?.length ?? 0));
      process.env.MCP_MAX_SNAPSHOT_BYTES = String(Math.ceil(size * 2.5));
      await rename(id, 'fourth');
      expect((await interventions()).map((row) => !!row.snapshot)).toEqual([
        true,
        false,
        false,
        true,
      ]);
      process.env.MCP_MAX_SNAPSHOT_BYTES = String(size);
      await expect(rename(id, 'fifth')).rejects.toMatchObject({
        code: 'UNDO_STORAGE_FULL',
      });
      expect((await state(id))?.name).toBe('fourth');
      // Annuler reste possible quand la place manque.
      const undo = await call('undo', { chronicleId: `desk-${id}` });
      expect(undo.isError).toBeFalsy();
      expect((await state(id))?.name).toBe('third');
    });
  });
});
