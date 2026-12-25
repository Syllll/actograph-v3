import { formatInterventionId, parseChronicleId } from '../../contracts/ids';
import { ChronicleWriter } from '../../domain/write/chronicle-writer';
import { BobFixture, IsolationCase, SECRET } from '../../test/isolation-case';
import type { McpHarness, TestUser, ToolResult } from '../../test/mcp-harness';

/** Active une seule fois : chaque appel à `enable` change l'epoch du contexte. */
async function enable(h: McpHarness, user: TestUser): Promise<void> {
  const rows = await h.db.query(
    `SELECT epoch FROM mcp_settings WHERE "userId" = ${h.users[user]}`,
  );
  if (!rows.length) await h.enable(user);
}

/** Une chronique modifiée par l'IA de Bob, et un ticket donné à Bob. */
async function setup(h: McpHarness, bob: BobFixture) {
  await enable(h, 'alice');
  await enable(h, 'bob');
  const writer = h.module.get(ChronicleWriter);
  const change = (user: TestUser, chronicleId: number) =>
    writer.modify(
      h.context(user),
      { tool: 'test', chronicleId, summary: SECRET },
      async () => null,
    );
  const { interventionId } = await change('bob', bob.chronicleDbId);

  const alice = `desk-${await h.addChronicle('alice', { name: 'Alice' })}`;
  await writer.modify(
    h.context('alice'),
    {
      tool: 'test',
      chronicleId: parseChronicleId('desktop', alice),
      summary: 'Alice',
    },
    async () => null,
  );
  const asked = await h.callTool(h.context('bob'), 'delete_chronicles', {
    ids: [bob.chronicleId],
  });
  return {
    alice,
    bobIntervention: formatInterventionId('desktop', interventionId),
    bobTicket: asked.structuredContent.confirmationTicket,
  };
}

/** Refusé pour la bonne raison, et non parce que la fonction serait coupée. */
function refused(...codes: string[]) {
  return (result: ToolResult) => {
    expect(result.isError).toBe(true);
    expect(codes).toContain(result.structuredContent.error.code);
  };
}

/** Des lignes valables : le refus ne peut venir que de la chronique visée. */
const ROWS = [{ time: '2026-12-01 10:00', observable: SECRET }];

export const WRITE_ISOLATION_CASES: Record<string, IsolationCase> = {
  create_chronicle: {
    setup,
    calls: (bob) => [
      {
        name: 'Alice',
        mode: 'calendar',
        timeZone: 'Europe/Paris',
        copyProtocolFrom: bob.chronicleId,
        readings: ROWS,
      },
      {
        name: 'Alice',
        mode: 'chronometer',
        copyProtocolFrom: bob.chronicleId,
        dryRun: true,
      },
    ],
    check: refused('NOT_FOUND'),
  },
  add_readings: {
    setup,
    calls: (bob) => [
      { chronicleId: bob.chronicleId, readings: ROWS },
      { chronicleId: bob.chronicleId, readings: ROWS, dryRun: true },
      {
        chronicleId: bob.chronicleId,
        readings: [{ ...ROWS[0], category: bob.itemId }],
        onUnknownObservable: 'add',
        outOfBounds: 'extend',
      },
    ],
    check: refused('NOT_FOUND'),
  },
  edit_readings: {
    setup,
    calls: (bob, { alice = 'desk-1', bobTicket }) => [
      {
        chronicleId: bob.chronicleId,
        operations: [{ op: 'delete', select: {} }],
      },
      {
        chronicleId: bob.chronicleId,
        operations: [{ op: 'delete', select: {} }],
        confirmationTicket: bobTicket ?? 'x',
      },
      // Dans sa propre chronique, Alice vise un relevé et un observable de Bob.
      {
        chronicleId: alice,
        operations: [
          { op: 'delete', ids: [bob.readingId] },
          { op: 'shift', ids: [bob.readingId], by: '+1s' },
          {
            op: 'update',
            readings: [{ id: bob.readingId, description: 'x' }],
          },
          { op: 'rename', observable: bob.itemId, to: bob.itemId },
        ],
      },
    ],
    check: refused('NOT_FOUND', 'INVALID_INPUT'),
  },
  edit_protocol: {
    setup,
    calls: (bob, { alice = 'desk-1', bobTicket }) => [
      {
        chronicleId: bob.chronicleId,
        operations: [{ op: 'rename', category: bob.itemId, to: 'x' }],
      },
      {
        chronicleId: bob.chronicleId,
        operations: [
          { op: 'remove', category: bob.itemId, readings: 'delete' },
        ],
        confirmationTicket: bobTicket ?? 'x',
      },
      {
        chronicleId: alice,
        operations: [
          { op: 'rename', category: bob.itemId, to: 'x' },
          { op: 'remove', observable: bob.itemId, readings: 'delete' },
          { op: 'setDisplay', category: bob.itemId, color: 'red' },
        ],
      },
    ],
    check: refused('NOT_FOUND', 'INVALID_INPUT'),
  },
  edit_chronicle: {
    setup,
    calls: (bob, { alice = 'desk-1' }) => [
      { chronicleId: bob.chronicleId, set: { name: 'Alice' } },
      { chronicleId: bob.chronicleId, closeRecording: {}, dryRun: true },
      {
        chronicleId: alice,
        annotations: {
          add: [
            {
              kind: 'note',
              at: '2026-12-01 10:00',
              text: 'x',
              observable: bob.itemId,
            },
          ],
        },
      },
    ],
    check: refused('NOT_FOUND', 'INVALID_INPUT'),
  },
  delete_chronicles: {
    setup,
    calls: (bob, { alice = 'desk-1', bobTicket }) => [
      { ids: [bob.chronicleId] },
      { ids: [alice, bob.chronicleId] },
      { ids: [bob.chronicleId], confirmationTicket: bobTicket ?? 'x' },
      { ids: [alice], confirmationTicket: bobTicket ?? 'x' },
    ],
    check: refused('NOT_FOUND', 'CONFIRMATION_INVALID'),
  },
  history: {
    setup,
    calls: (bob) => [{}, { limit: 100 }, { chronicleId: bob.chronicleId }],
    check: (result) => {
      if (result.isError) return refused('NOT_FOUND')(result);
      expect(result.structuredContent.interventions.length).toBeGreaterThan(0);
      for (const row of result.structuredContent.interventions) {
        expect(row.chronicleName).toBe('Alice');
      }
    },
  },
  undo: {
    setup,
    calls: (bob, { alice = 'desk-1', bobIntervention, bobTicket }) => [
      { chronicleId: bob.chronicleId },
      { chronicleId: bob.chronicleId, toInterventionId: bobIntervention },
      { chronicleId: alice, toInterventionId: bobIntervention ?? 'desk-i1' },
      {
        chronicleId: bob.chronicleId,
        includeLater: true,
        confirmationTicket: bobTicket ?? 'x',
      },
    ],
    check: refused('NOT_FOUND'),
  },
};
