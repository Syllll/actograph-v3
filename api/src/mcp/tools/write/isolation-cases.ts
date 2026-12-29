import { ANNOTATIONS_META_KEY } from '@actograph/core';
import { formatInterventionId, parseChronicleId } from '../../contracts/ids';
import { ChronicleWriter } from '../../domain/write/chronicle-writer';
import { BobFixture, IsolationCase, SECRET } from '../../test/isolation-case';
import type {
  ChronicleSeed,
  McpHarness,
  TestUser,
  ToolResult,
} from '../../test/mcp-harness';
import { category } from '../read/fixtures';

/** Active une seule fois : chaque appel à `enable` change l'epoch du contexte. */
export async function enable(h: McpHarness, user: TestUser): Promise<void> {
  const rows = await h.db.query(
    `SELECT epoch FROM mcp_settings WHERE "userId" = ${h.users[user]}`,
  );
  if (!rows.length) await h.enable(user);
}

/** Identifiants d'une autre chronique que celle visée. */
interface Elsewhere {
  reading: number;
  category: string;
  observable: string;
  annotation: string;
}

const annotated = (id: string, text: string) => ({
  timeZone: 'Europe/Paris',
  [ANNOTATIONS_META_KEY]: {
    version: 1,
    items: [{ id, kind: 'note', at: Date.parse('2026-12-01T10:05Z'), text }],
  },
});
const reading = (type: string, name: string, time: string) => ({
  type: type as never,
  name,
  dateTime: `2026-12-01T${time}:00Z`,
});
const OWN: Partial<ChronicleSeed> = {
  meta: annotated('own-note', 'x'),
  items: [
    category('Posture', 'continuous', ['Debout', 'Assis']),
    category('Lieu', 'continuous', ['Atelier']),
  ],
  readings: [
    reading('start', 'Début', '10:00'),
    reading('data', 'Debout', '10:05'),
    reading('data', 'Assis', '10:10'),
    reading('stop', 'Fin', '11:00'),
  ],
};
const OTHER: Partial<ChronicleSeed> = {
  meta: annotated('other-note', 'x'),
  items: [category('Ailleurs', 'continuous', ['Loin', 'Près'])],
  readings: [
    reading('start', 'Début', '10:00'),
    reading('data', 'Loin', '10:05'),
    reading('stop', 'Fin', '11:00'),
  ],
};

/** Une chronique modifiée par l'IA de Bob, et un ticket donné à Bob. */
async function setup(h: McpHarness, bob: BobFixture) {
  await enable(h, 'alice');
  await enable(h, 'bob');
  const writer = h.module.get(ChronicleWriter);
  const change = (user: TestUser, chronicleId: number, summary = SECRET) =>
    writer.modify(
      h.context(user),
      { tool: 'test', chronicleId, summary },
      async () => null,
    );
  const { interventionId } = await change('bob', bob.chronicleDbId);
  await h.addChronicle('bob', {
    name: SECRET,
    meta: annotated('bob-note', SECRET),
  });

  const add = async (seed: Partial<ChronicleSeed>) => {
    const chronicleId = `desk-${await h.addChronicle('alice', {
      name: 'Alice',
      ...seed,
    })}`;
    const dbId = parseChronicleId('desktop', chronicleId);
    const intervention = await change('alice', dbId, 'Alice');
    const readings = await h.db.query(
      `SELECT id FROM readings WHERE "observationId" = ${dbId} ORDER BY id`,
    );
    return {
      chronicleId,
      readings: readings.map(({ id }: { id: number }) => Number(id)),
      intervention: formatInterventionId(
        'desktop',
        intervention.interventionId,
      ),
    };
  };
  const own = await add(OWN);
  // Une autre chronique du même compte est tout aussi hors de portée.
  const other = await add(OTHER);
  const asked = await h.callTool(h.context('bob'), 'delete_chronicles', {
    ids: [bob.chronicleId],
  });
  const elsewhere: Elsewhere[] = [
    {
      reading: bob.readingId,
      category: bob.itemId,
      observable: bob.itemId,
      annotation: 'bob-note',
    },
    {
      reading: other.readings[1],
      category: 'cat-Ailleurs',
      observable: 'obs-Loin',
      annotation: 'other-note',
    },
  ];
  return {
    alice: own.chronicleId,
    mine: own.readings[1],
    elsewhere,
    otherIntervention: other.intervention,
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

/**
 * Dans la chronique d'Alice, un seul identifiant venu d'ailleurs, à chaque
 * place qui en accepte un, parfois à côté d'un des siens. L'envoi est par
 * ailleurs valable : seul cet identifiant peut le faire refuser.
 */
const mixed = (
  { alice = 'desk-1', mine = 1, elsewhere = [] }: Record<string, any>,
  calls: (from: Elsewhere, mine: number) => object[],
) =>
  (elsewhere as Elsewhere[]).flatMap((from) =>
    calls(from, mine).map((args) => ({ chronicleId: alice, ...args })),
  );
const operation = (op: string, args: object) => ({
  operations: [{ op, ...args }],
});
const AT = '2026-12-01 11:06';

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
    calls: (bob, extra) => [
      { chronicleId: bob.chronicleId, readings: ROWS },
      { chronicleId: bob.chronicleId, readings: ROWS, dryRun: true },
      {
        chronicleId: bob.chronicleId,
        readings: [{ ...ROWS[0], category: bob.itemId }],
        onUnknownObservable: 'add',
        outOfBounds: 'extend',
      },
      ...mixed(extra, ({ category, observable }) => [
        {
          readings: [
            { time: AT, observable: 'Debout' },
            { time: AT, observable },
          ],
        },
        { readings: [{ time: AT, observable: 'Debout', category }] },
      ]),
    ],
    check: refused('NOT_FOUND', 'INVALID_INPUT'),
  },
  edit_readings: {
    setup,
    calls: (bob, { alice = 'desk-1', bobTicket, ...extra }) => [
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
      ...mixed({ ...extra, alice }, (from, mine) => [
        operation('delete', { ids: [mine, from.reading] }),
        operation('shift', { ids: [mine, from.reading], by: '+1s' }),
        operation('update', {
          readings: [
            { id: mine, description: 'x' },
            { id: from.reading, description: 'x' },
          ],
        }),
        operation('update', {
          readings: [{ id: mine, observable: from.observable }],
        }),
        operation('rename', { observable: from.observable, to: 'Assis' }),
        operation('rename', { observable: 'Debout', to: from.observable }),
        operation('delete', { select: { category: from.category } }),
        operation('replaceRange', {
          category: from.category,
          from: '2026-12-01 11:00',
          to: '2026-12-01 11:30',
          readings: [],
        }),
        operation('replaceRange', {
          category: 'Posture',
          from: '2026-12-01 11:00',
          to: '2026-12-01 11:30',
          readings: [{ time: AT, observable: from.observable }],
        }),
      ]),
    ],
    check: refused('NOT_FOUND', 'INVALID_INPUT'),
  },
  edit_protocol: {
    setup,
    calls: (bob, { alice = 'desk-1', bobTicket, ...extra }) => [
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
      ...mixed({ ...extra, alice }, ({ category, observable }) => [
        operation('remove', {
          observable: 'Debout',
          readings: 'reassign',
          reassignTo: observable,
        }),
        operation('move', { observable: 'Debout', toCategory: category }),
        operation('move', { observable, toCategory: 'Lieu' }),
        operation('addObservable', { category, name: 'Neuf' }),
        operation('setKind', { category, kind: 'event' }),
        operation('setDisplay', {
          category: 'Posture',
          displayMode: 'background',
          targetCategory: category,
        }),
        {
          operations: [
            { op: 'rename', observable: 'Debout', to: 'Droit' },
            { op: 'rename', observable, to: 'x' },
          ],
        },
      ]),
    ],
    check: refused('NOT_FOUND', 'INVALID_INPUT'),
  },
  edit_chronicle: {
    setup,
    calls: (bob, { alice = 'desk-1', ...extra }) => [
      { chronicleId: bob.chronicleId, set: { name: 'Alice' } },
      { chronicleId: bob.chronicleId, closeRecording: {}, dryRun: true },
      { chronicleId: bob.chronicleId, graph: { friezeHeight: 26 } },
      { chronicleId: bob.chronicleId, annotations: { visible: false } },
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
      ...mixed({ ...extra, alice }, (from) => {
        const note = { kind: 'note', at: AT, text: 'x' };
        return [
          { add: [{ ...note, category: from.category }] },
          { add: [note, { ...note, observable: from.observable }] },
          {
            add: [
              {
                ...note,
                kind: 'zone',
                to: '2026-12-01 11:30',
                rows: [{ category: from.category }],
              },
            ],
          },
          { update: [{ id: from.annotation, text: 'x' }] },
          { update: [{ id: 'own-note', observable: from.observable }] },
          { remove: ['own-note', from.annotation] },
        ].map((annotations) => ({ annotations }));
      }),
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
    calls: (bob) => [
      {},
      { limit: 100 },
      { chronicleId: bob.chronicleId },
      { projectId: bob.projectId },
    ],
    check: (result) => {
      if (result.isError) return refused('NOT_FOUND')(result);
      expect(result.structuredContent.interventions.length).toBeGreaterThan(0);
      for (const row of result.structuredContent.interventions) {
        expect(row.chronicleName ?? row.projectName).toBe('Alice');
      }
    },
  },
  undo: {
    setup,
    calls: (
      bob,
      {
        alice = 'desk-1',
        bobIntervention,
        bobTicket,
        otherIntervention = 'desk-i1',
      },
    ) => [
      { chronicleId: bob.chronicleId },
      { chronicleId: bob.chronicleId, toInterventionId: bobIntervention },
      { projectId: bob.projectId },
      { projectId: bob.aliceProjectId, toInterventionId: bob.projectChange },
      { chronicleId: alice, toInterventionId: bobIntervention ?? 'desk-i1' },
      { chronicleId: alice, toInterventionId: otherIntervention },
      {
        chronicleId: bob.chronicleId,
        includeLater: true,
        confirmationTicket: bobTicket ?? 'x',
      },
    ],
    check: refused('NOT_FOUND'),
  },
};
