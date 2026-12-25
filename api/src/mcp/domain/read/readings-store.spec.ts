import { compareReadingsByTime, ReadingTypeEnum } from '@actograph/core';
import { McpDb } from '../../db/mcp-db';
import { McpHarness, startMcpHarness } from '../../test/mcp-harness';
import { OwnedChronicles } from '../owned-chronicles';
import { loadView } from './chronicle-view';
import { readingPage } from './readings-store';
import { SessionScope } from './session-scope';

jest.setTimeout(60_000);
const { DATA, START, STOP, PAUSE_START, PAUSE_END } = ReadingTypeEnum;

/** Suite reproductible : un échec se rejoue à l'identique. */
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

describe('readings read in SQL', () => {
  let h: McpHarness;
  beforeAll(async () => {
    h = await startMcpHarness();
  });
  afterAll(() => h?.stop());

  it('keeps the order of the application, by pages, and says what is outside', async () => {
    const db = h.module.get(McpDb);
    const chronicles = h.module.get(OwnedChronicles);
    const reasons = new Set<string | undefined>();
    for (let seed = 1; seed <= 60; seed++) {
      const pick = random(seed);
      const types = [DATA, DATA, DATA, START, STOP, PAUSE_START, PAUSE_END];
      const number = await h.addChronicle('alice', {
        name: `Essai ${seed}`,
        readings: Array.from({ length: 2 + pick(14) }, () => ({
          type: types[pick(types.length)],
          name: `O${pick(3)}`,
          // Peu d'instants différents : l'ordre se joue sur la position.
          dateTime: new Date(
            Date.UTC(2026, 11, 14, 8) + pick(5) * 1_500,
          ).toISOString(),
          sortOrder: pick(3) ? pick(6) : (null as any),
        })),
      });
      const ctx = h.context('alice');
      const view = await loadView(ctx, { db, chronicles }, `desk-${number}`);
      const expected = [...view.readings].sort(compareReadingsByTime);
      expect(view.readings).toEqual(expected);

      await db.read(async (manager) => {
        const chronicle = await chronicles.load(manager, ctx.userId, number);
        const scope = new SessionScope(
          await readingPage(manager, chronicle, { types: [START, STOP] }, null),
        );
        const seen = [];
        let after = null;
        for (;;) {
          const page: any[] = await readingPage(
            manager,
            chronicle,
            {},
            after,
            3,
          );
          seen.push(...page);
          if (page.length < 3) break;
          const last = page[2];
          after = {
            ms: Date.parse(last.dateTime),
            rank: last.sortOrder ?? last.id,
            id: last.id,
          };
        }
        expect(seen.map(({ id }) => id)).toEqual(expected.map(({ id }) => id));
        const outside = seen.map((reading) => scope.outside(reading));
        expect([seed, outside]).toEqual([
          seed,
          expected.map((reading) => view.outside.get(reading)),
        ]);
        outside.forEach((reason) => reasons.add(reason));
      });
    }
    expect([...reasons].sort()).toEqual([
      'after_end',
      'before_start',
      'between_sessions',
      undefined,
    ]);
  });
});
