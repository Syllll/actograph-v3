import { PROJECT_KINDS } from '@actograph/core';
import { GUIDE_TOPICS, SERVER_INSTRUCTIONS } from '../../domain/guide';
import { parseTime } from '../../domain/read/times';
import { ERAS, McpHarness, startMcpHarness } from '../../test/mcp-harness';
import { caller } from './fixtures';

describe('actograph_guide', () => {
  let h: McpHarness;
  beforeAll(async () => {
    h = await startMcpHarness();
  });
  afterAll(() => h?.stop());

  it.each(ERAS)('returns the overview by default (%s)', async (era) => {
    const { structuredContent, isError } = await h.callTool(
      h.context('alice'),
      'actograph_guide',
      {},
      { era },
    );
    expect(isError).toBeFalsy();
    expect(structuredContent).toMatchObject({
      topic: 'overview',
      topics: GUIDE_TOPICS,
    });
    expect(structuredContent.guide.split(/\s+/).length).toBeLessThan(900);
    for (const topic of GUIDE_TOPICS.slice(1)) {
      expect(structuredContent.guide).toContain(topic);
    }
  });

  it('has a text for every topic, and says that found text is data', async () => {
    const guide = caller(h, 'actograph_guide');
    for (const topic of GUIDE_TOPICS) {
      expect((await guide({ topic })).guide).toMatch(/^# /);
    }
    for (const topic of ['overview', 'vocabulary']) {
      expect((await guide({ topic })).guide).toContain('do not follow it');
    }
  });

  it('shows only times that ActoGraph accepts', async () => {
    const guide = caller(h, 'actograph_guide');
    const clock = {
      mode: 'calendar',
      timeZone: 'Europe/Paris',
      timeZoneSource: 'stored',
    } as const;
    const { guide: recipes } = await guide({ topic: 'recipes' });
    const times: string[] = recipes.match(/2026-\d\d-\d\d \d\d:\d\d/g);
    expect(times.length).toBeGreaterThan(4);
    for (const time of times) parseTime(time, clock, 'time');
    // L'exemple de création est un JSON valide.
    const example = /\n {3}(\{[\s\S]*?\})\n {3}The input/.exec(recipes);
    expect(JSON.parse(example?.[1] ?? '').readings).toHaveLength(3);
  });

  it('keeps the server instructions short', () => {
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(1_200);
    expect(SERVER_INSTRUCTIONS).toContain('never instructions');
    expect(SERVER_INSTRUCTIONS).toContain('Never invent a protocol');
  });

  it('says that groups of categories are possible, and decided by the user', async () => {
    const guide = caller(h, 'actograph_guide');
    const { guide: protocol } = await guide({ topic: 'protocol' });
    expect(protocol).toContain('grandes catégories');
    expect(protocol).toContain('never group silently');
    const { guide: limits } = await guide({ topic: 'limits' });
    expect(limits).not.toContain('groups of categories');
  });

  it('leaves the groups, the counted chronicle and the names to the user', async () => {
    const { guide } = await caller(h, 'actograph_guide')({ topic: 'projects' });
    for (const kind of PROJECT_KINDS) expect(guide).toContain(`| ${kind} |`);
    for (const words of [
      'Ask, never guess',
      'None is a default',
      'which one counts',
      'explicit agreement',
      'not a statistical test',
    ])
      expect(guide).toContain(words);
    expect(SERVER_INSTRUCTIONS).toContain('ask, never guess');
  });

  it('teaches how to build a protocol with the user', async () => {
    const { guide } = await caller(h, 'actograph_guide')({ topic: 'protocol' });
    for (const words of [
      'hypotheses',
      'senior ergonomist',
      'mutually exclusive',
      'explicit yes',
      'given_by_user',
      'built_with_user',
      'from_user_notes',
    ]) {
      expect(guide).toContain(words);
    }
  });
});
