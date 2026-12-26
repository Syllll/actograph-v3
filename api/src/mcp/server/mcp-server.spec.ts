import type { McpToolDefinition } from '../contracts/tool';
import { McpToolError } from '../contracts/errors';
import { ERAS, McpHarness, startMcpHarness } from '../test/mcp-harness';
import { MCP_TOOLS } from '../tools';
import { McpServerFactory } from './mcp-server';
import { createRegistry } from './registry';

const sdkModules = () =>
  Object.keys(require.cache).filter((path) =>
    /@modelcontextprotocol|mcp[\\/]server[\\/]sdk\./.test(path),
  );

const tool = (
  name: string,
  handler: McpToolDefinition['handler'],
): McpToolDefinition => ({
  ...MCP_TOOLS[0],
  name,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler,
});

describe('MCP server', () => {
  let h: McpHarness;
  beforeAll(async () => {
    h = await startMcpHarness();
  });
  afterAll(() => h?.stop());

  // Doit rester le premier essai : les suivants chargent le SDK.
  it('does nothing until the first MCP request', async () => {
    const tables = h.db.entityMetadatas
      .map(({ tableName }) => tableName)
      .filter((name) => /^(mcp|oauth)_/.test(name));
    expect(tables).toHaveLength(9);
    for (const table of tables) {
      expect([table, await h.db.manager.count(table)]).toEqual([table, 0]);
    }
    expect(sdkModules()).toEqual([]);

    await h.rpc(h.context('alice'), 'tools/list');
    expect(sdkModules().length).toBeGreaterThan(1);
  });

  it('refuses two tools with the same name', () => {
    expect(() => createRegistry([...MCP_TOOLS, MCP_TOOLS[0]])).toThrow(
      'Duplicate MCP tool: list_chronicles',
    );
  });

  describe.each(ERAS)('protocol %s', (era) => {
    it('lists every registered tool as plain JSON', async () => {
      const { status, type, body } = await h.rpc(
        h.context('alice'),
        'tools/list',
        {},
        { era },
      );
      expect(status).toBe(200);
      expect(type).toMatch(/^application\/json/);
      expect(
        body.result.tools.map(({ name, annotations, inputSchema }: any) => ({
          name,
          annotations,
          inputSchema,
        })),
      ).toEqual(
        MCP_TOOLS.map(({ name, annotations, inputSchema }) => ({
          name,
          annotations,
          inputSchema,
        })),
      );
    });

    it('refuses invalid arguments before the tool runs', async () => {
      for (const args of [{ limit: 0 }, { limit: '5' }, { unknown: 1 }]) {
        const result = await h.callTool(
          h.context('alice'),
          'list_chronicles',
          args,
          { era },
        );
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain('Input validation error');
      }
    });
  });

  describe('with other tools', () => {
    const extra = [
      tool('leaky', async () => {
        throw new Error('SELECT * FROM users /home/alice/secret.db');
      }),
      tool('expected', async () => {
        throw new McpToolError('BAD_ROW', 'Row 2 is wrong.', { index: 2 });
      }),
      tool('rich', async (ctx) => ({
        structured: { canElicit: ctx.canElicit, source: 'forged' },
        texts: ['more'],
        images: [{ data: 'AAAA', mimeType: 'image/png' }],
      })),
    ];
    let original: McpServerFactory['tools'];
    let factory: { tools: McpServerFactory['tools']; http?: unknown };
    beforeAll(() => {
      factory = h.module.get(McpServerFactory) as any;
      original = factory.tools;
      factory.tools = createRegistry(extra);
      factory.http = undefined;
    });
    afterAll(() => {
      factory.tools = original;
      factory.http = undefined;
    });

    it.each(ERAS)('converts errors without leaking (%s)', async (era) => {
      const log = jest.spyOn(console, 'error').mockImplementation();
      try {
        const ctx = h.context('alice');
        const leaky = await h.callTool(ctx, 'leaky', {}, { era });
        expect(leaky.isError).toBe(true);
        expect(leaky.structuredContent).toMatchObject({
          source: 'desktop',
          error: { code: 'INTERNAL_ERROR' },
        });
        expect(JSON.stringify(leaky)).not.toMatch(/SELECT|secret/);
        expect(log).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(log.mock.calls)).not.toMatch(/SELECT|secret/);

        const expected = await h.callTool(ctx, 'expected', {}, { era });
        expect(expected.isError).toBe(true);
        expect(JSON.parse(expected.content[0].text ?? '')).toEqual({
          source: 'desktop',
          error: {
            code: 'BAD_ROW',
            message: 'Row 2 is wrong.',
            details: { index: 2 },
          },
        });
        expect(log).toHaveBeenCalledTimes(1);
      } finally {
        log.mockRestore();
      }
    });

    it('repeats the structured result as text, then adds texts and images', async () => {
      const result = await h.callTool(
        h.context('alice', { door: 'web' }),
        'rich',
      );
      expect(result.structuredContent).toEqual({
        canElicit: false,
        source: 'web',
      });
      expect(result.content).toEqual([
        { type: 'text', text: JSON.stringify(result.structuredContent) },
        { type: 'text', text: 'more' },
        { type: 'image', data: 'AAAA', mimeType: 'image/png' },
      ]);
    });

    it('knows whether the client can show a confirmation', async () => {
      const can = async (options: object) =>
        (await h.callTool(h.context('alice'), 'rich', {}, options))
          .structuredContent.canElicit;
      expect(await can({ capabilities: { elicitation: {} } })).toBe(true);
      expect(await can({ capabilities: { elicitation: { form: {} } } })).toBe(
        true,
      );
      expect(await can({ capabilities: { elicitation: { url: {} } } })).toBe(
        false,
      );
      expect(await can({ era: '2025-11-25' })).toBe(false);
    });
  });
});
