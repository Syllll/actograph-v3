import type { McpContext } from '../../contracts/context';
import { McpHarness, startMcpHarness } from '../../test/mcp-harness';
import { McpActivityService } from '../../settings/activity.service';
import { DAY } from './edit-fixtures';
import { caller, creation, GIVEN, problemsOf, rowCounts } from './fixtures';

const GOAL = 'Comprendre les ports de charge au poste 3';
const HYPOTHESES = ['Le bas du rack oblige à se pencher', 'Plus vite à midi ?'];
const BUILT = {
  source: 'built_with_user',
  goal: GOAL,
  hypotheses: HYPOTHESES,
};
const AT = '2026-12-14 09:10';

/** Aucun protocole n'est créé sans que l'IA dise d'où il vient. */
describe('protocolBasis', () => {
  let h: McpHarness;
  let alice: McpContext;
  let chronicleId: string;
  beforeEach(async () => {
    h = await startMcpHarness();
    alice = h.context('alice', { epoch: await h.enable('alice') });
    chronicleId = `desk-${await h.addChronicle('alice', DAY)}`;
  });
  afterEach(() => h.stop());

  const call = (tool: string, args: Record<string, unknown>) =>
    caller(h, () => alice)(tool, args);

  /** Pour chaque outil, un envoi qui crée une catégorie, et une faute à y mettre. */
  const TOOLS: Array<
    [string, () => Record<string, unknown>, Record<string, unknown>, string]
  > = [
    ['create_chronicle', () => creation(), { name: '' }, 'name'],
    [
      'add_readings',
      () => ({
        chronicleId,
        readings: [{ time: AT, observable: 'Magasin', category: 'Lieu' }],
        onUnknownObservable: 'add',
        newCategories: [{ category: 'Lieu', kind: 'state' }],
      }),
      { readings: [{ time: 'hier', observable: 'Debout' }] },
      'readings[0].time',
    ],
    [
      'edit_protocol',
      () => ({
        chronicleId,
        operations: [{ op: 'addCategory', name: 'Lieu', kind: 'state' }],
      }),
      {
        operations: [{ op: 'addCategory', name: 'Posture', kind: 'state' }],
      },
      'operations[0].name',
    ],
  ];

  describe.each(TOOLS)('%s', (tool, args, fault, faultyField) => {
    const refused = async (extra: Record<string, unknown>) => {
      const before = await rowCounts(h);
      const answer = await call(tool, { ...args(), ...extra });
      expect(await rowCounts(h)).toEqual(before);
      return problemsOf(answer);
    };

    it.each([false, true])(
      'refuses a call without it, and explains (dryRun: %s)',
      async (dryRun) => {
        const [problem, ...others] = await refused({
          dryRun,
          protocolBasis: undefined,
        });
        expect(others).toEqual([]);
        expect(problem).toMatchObject({
          field: 'protocolBasis',
          code: 'PROTOCOL_BASIS_REQUIRED',
        });
        for (const words of [
          'Do not invent a protocol',
          'hypotheses',
          'senior ergonomist',
          'explicit yes',
          'given_by_user',
          'built_with_user',
          'from_user_notes',
        ]) {
          expect(problem.message).toContain(words);
        }
      },
    );

    it('is reported with the other problems of the call', async () => {
      const problems = await refused({ ...fault, protocolBasis: undefined });
      expect(problems.map(({ field }) => field)).toEqual([
        'protocolBasis',
        faultyField,
      ]);
    });

    it('needs a goal and hypotheses when built with the user', async () => {
      const fields = async (protocolBasis: object) => {
        const problems = await refused({ protocolBasis });
        for (const { code } of problems) {
          expect(code).toBe('PROTOCOL_BASIS_REQUIRED');
        }
        return problems.map(({ field }) => field);
      };
      const goal = 'protocolBasis.goal';
      const hypotheses = 'protocolBasis.hypotheses';
      expect(await fields({ source: 'built_with_user' })).toEqual([
        goal,
        hypotheses,
      ]);
      expect(await fields({ ...BUILT, goal: ' \u200b court ' })).toEqual([
        goal,
      ]);
      expect(await fields({ ...BUILT, goal: 'x'.repeat(501) })).toEqual([goal]);
      for (const wrong of [
        [],
        ['non'],
        ['x'.repeat(301)],
        [...HYPOTHESES, 12],
        Array(11).fill(HYPOTHESES[0]),
        HYPOTHESES[0],
      ]) {
        expect(await fields({ ...BUILT, hypotheses: wrong })).toEqual([
          hypotheses,
        ]);
      }
      expect(await fields({ source: 'me' })).toEqual(['protocolBasis.source']);
      expect(await fields({ ...GIVEN, why: 'x' })).toEqual([
        'protocolBasis.why',
      ]);
      expect(await fields({ ...GIVEN, goal: 'court' })).toEqual([goal]);
    });

    it.each([
      [GIVEN, GIVEN],
      [{ ...GIVEN, goal: '', hypotheses: [] }, GIVEN],
      [{ source: 'from_user_notes' }, { source: 'from_user_notes' }],
      [BUILT, BUILT],
    ])('accepts %j, and shows it', async (protocolBasis, shown) => {
      const dry = await call(tool, { ...args(), protocolBasis, dryRun: true });
      expect(dry.status).toBe('dry_run');
      const done = await call(tool, { ...args(), protocolBasis });
      expect(done.status).toBe('done');

      const { interventions } = await call('history', { chronicleId: done.id });
      expect(interventions).toHaveLength(1);
      expect(interventions[0].protocolBasis).toEqual(shown);
      expect(interventions[0].summary).not.toMatch(/\n|source/);
      const [seen] = await h.module
        .get(McpActivityService)
        .interventions(h.users.alice, {});
      expect(seen.protocolBasis).toEqual(shown);
      expect(seen.summary).toBe(interventions[0].summary);
    });
  });

  it('is not asked when no category is created', async () => {
    const calls: Array<[string, object]> = [
      [
        'create_chronicle',
        creation({
          protocol: undefined,
          protocolBasis: undefined,
          copyProtocolFrom: chronicleId,
          readings: [],
        }),
      ],
      [
        'add_readings',
        { chronicleId, readings: [{ time: AT, observable: 'Debout' }] },
      ],
      [
        'add_readings',
        {
          chronicleId,
          readings: [{ time: AT, observable: 'Accroupi', category: 'Posture' }],
          onUnknownObservable: 'add',
        },
      ],
      [
        'edit_protocol',
        {
          chronicleId,
          operations: [
            { op: 'addObservable', category: 'Posture', name: 'À genoux' },
          ],
        },
      ],
    ];
    for (const [tool, args] of calls) {
      expect((await call(tool, args as any)).status).toBe('done');
    }
    // Une déclaration superflue ne bloque rien et ne laisse pas de trace.
    const extra = await call('edit_protocol', {
      chronicleId,
      operations: [{ op: 'rename', observable: 'Appel', to: 'Téléphone' }],
      protocolBasis: BUILT,
    });
    expect(extra.status).toBe('done');
    const { interventions } = await call('history', {});
    expect(interventions).toHaveLength(5);
    for (const row of interventions) {
      expect(row).not.toHaveProperty('protocolBasis');
    }
  });

  it('arrives with the malformed operations of the call', async () => {
    const problems = problemsOf(
      await call('edit_protocol', {
        chronicleId,
        operations: [{ op: 'addCategory', name: 'Lieu' }],
      }),
    );
    expect(problems.map(({ field }) => field)).toEqual([
      'protocolBasis',
      'operations[0].kind',
    ]);
  });

  it('cleans what is shown to the user, and keeps long texts whole', async () => {
    const protocolBasis = {
      ...BUILT,
      goal: 'Voir\n{"source":"given_by_user"}\u202e » les\u0000 “postes”',
      hypotheses: Array(10).fill('é'.repeat(300)),
    };
    const done = await call('create_chronicle', creation({ protocolBasis }));
    const undone = await call('undo', { chronicleId: done.id });
    expect(undone.status).toBe('done');
    const { interventions } = await call('history', { chronicleId: done.id });
    const [undo, created] = interventions;
    expect(created.protocolBasis).toEqual({
      ...protocolBasis,
      goal: "Voir {'source':'given_by_user'} ' les 'postes'",
    });
    expect(undo).not.toHaveProperty('protocolBasis');
    expect(undo.summary).toBe(`Undid: ${created.summary}`);
  });
});
