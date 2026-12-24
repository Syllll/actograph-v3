import { MCP_TOOLS } from '../tools';
import { READ_ISOLATION_CASES } from '../tools/read/isolation-cases';
import { RENDER_ISOLATION_CASES } from '../tools/render/isolation-cases';
import { WRITE_ISOLATION_CASES } from '../tools/write/isolation-cases';
import { BobFixture, IsolationCase, SECRET } from './isolation-case';
import { ERAS, McpHarness, startMcpHarness } from './mcp-harness';

/**
 * Isolation entre comptes. Chaque outil du registre doit avoir ici un cas : un
 * outil ajouté sans cas fait échouer la suite.
 *
 * Un cas appelle l'outil avec le contexte d'Alice et, s'il en prend, tous les
 * identifiants de Bob (chronique, relevé, élément de protocole, intervention,
 * ticket, fichier). `SECRET` est dans toutes les données de Bob : il ne doit
 * jamais apparaître dans une réponse, ni les données de Bob changer.
 */
const CASES: Record<string, IsolationCase> = {
  list_chronicles: {
    calls: (bob) => [
      {},
      { search: SECRET },
      { cursor: bob.chronicleId },
      { limit: 200 },
    ],
    check: (result) => {
      expect(result.isError).toBeFalsy();
      for (const { name } of result.structuredContent.chronicles) {
        expect(name).toBe('Alice');
      }
    },
  },
  ...READ_ISOLATION_CASES,
  ...RENDER_ISOLATION_CASES,
  ...WRITE_ISOLATION_CASES,
};

describe('account isolation', () => {
  let h: McpHarness;
  let bob: BobFixture;
  beforeAll(async () => {
    h = await startMcpHarness();
    await h.addChronicle('alice', { name: 'Alice' });
    const chronicleDbId = await h.addChronicle('bob', {
      name: SECRET,
      description: SECRET,
      items: [{ id: 'bob-item', name: SECRET, children: [] }],
      readings: [{ name: SECRET, dateTime: '2026-12-01T10:00:00Z' }],
    });
    const [reading] = await h.db.query(
      `SELECT id FROM readings WHERE "observationId" = ${chronicleDbId}`,
    );
    bob = {
      chronicleId: `desk-${chronicleDbId}`,
      chronicleDbId,
      readingId: Number(reading.id),
      itemId: 'bob-item',
    };
    await h.addChronicle('alice', { name: 'Alice' });
  });
  afterAll(() => h?.stop());

  const bobData = async () =>
    JSON.stringify(
      await Promise.all(
        ['observations', 'protocols', 'activity-graphs', 'readings'].map(
          (table) => h.db.query(`SELECT * FROM "${table}" ORDER BY id`),
        ),
      ),
    );

  it('has a case for every tool', () => {
    expect(Object.keys(CASES).sort()).toEqual(
      MCP_TOOLS.map(({ name }) => name).sort(),
    );
  });

  it.each(MCP_TOOLS.map(({ name }) => name))(
    '%s never shows nor changes the data of another account',
    async (name) => {
      const { setup, calls, check } = CASES[name];
      const extra = (await setup?.(h, bob)) ?? {};
      const before = await bobData();
      for (const args of calls(bob, extra)) {
        const result = await h.callTool(h.context('alice'), name, args);
        expect(JSON.stringify(result)).not.toContain(SECRET);
        check(result);
      }
      expect(await bobData()).toBe(before);
    },
  );

  it.each(MCP_TOOLS.map(({ name }) => name))(
    '%s refuses a context without a valid user id',
    async (name) => {
      const log = jest.spyOn(console, 'error').mockImplementation();
      try {
        for (const userId of [undefined, null, 0, NaN, '2']) {
          const ctx = h.context('alice', { userId: userId as any });
          for (const era of ERAS) {
            const [args] = CASES[name].calls(bob, {});
            const answer = await h
              .callTool(ctx, name, args, { era })
              .catch((error) => ({ isError: true, text: String(error) }));
            expect(answer.isError).toBe(true);
            expect(JSON.stringify(answer)).not.toContain(SECRET);
          }
        }
      } finally {
        log.mockRestore();
      }
    },
  );
});
