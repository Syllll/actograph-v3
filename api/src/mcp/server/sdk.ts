/**
 * Seul fichier qui importe `@modelcontextprotocol/*`. Il ne se charge que par
 * `load-sdk.ts` : ne jamais l'importer autrement que pour ses types.
 */
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
  AuthInfo,
  CallToolResult,
  CLIENT_CAPABILITIES_META_KEY,
  createMcpHandler,
  fromJsonSchema,
  isLegacyRequest,
  McpHandlerRequestOptions,
  McpRequestContext,
  McpServer,
  ServerContext,
  WebStandardStreamableHTTPServerTransport,
} from '@modelcontextprotocol/server';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { McpContext, toUserId } from '../contracts/context';
import { McpToolError, toToolErrorResult } from '../contracts/errors';
import type {
  McpToolDefinition,
  McpToolDeps,
  McpToolOutput,
} from '../contracts/tool';
import { SERVER_INSTRUCTIONS } from '../domain/guide';

export interface McpServerOptions {
  tools: readonly McpToolDefinition[];
  deps: McpToolDeps;
}

export interface McpHttp {
  handle(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: McpContext,
    body?: unknown,
  ): Promise<void>;
  close(): Promise<void>;
}

/**
 * Depuis 2026-07-28, chaque demande porte les capacités du client. Avant, elles
 * ne sont données qu'à `initialize`, qu'un serveur sans état ne revoit pas.
 */
function canElicit(call: ServerContext): boolean {
  const envelope = call.mcpReq.envelope as Record<string, unknown> | undefined;
  const capabilities = envelope?.[CLIENT_CAPABILITIES_META_KEY] as
    | { elicitation?: { form?: object; url?: object } }
    | undefined;
  const elicitation = capabilities?.elicitation;
  // `{}` vaut « formulaire », par compatibilité avec les premiers clients.
  return (
    !!elicitation &&
    (elicitation.form !== undefined || elicitation.url === undefined)
  );
}

function toResult(output: McpToolOutput, source: string): CallToolResult {
  const structuredContent = { ...output.structured, source };
  return {
    // Répété en texte pour les clients qui ignorent `structuredContent`.
    content: [
      { type: 'text', text: JSON.stringify(structuredContent) },
      ...(output.texts ?? []).map((text) => ({ type: 'text' as const, text })),
      ...(output.images ?? []).map((image) => ({
        type: 'image' as const,
        ...image,
      })),
    ],
    structuredContent,
  };
}

/** Le message d'une erreur inconnue peut porter du SQL ou des données : il est tu. */
function logUnknown(scope: string, error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error;
  const frames =
    error instanceof Error
      ? (error.stack ?? '')
          .split('\n')
          .filter((line) => /^\s+at /.test(line))
          .slice(0, 8)
          .join('\n')
      : '';
  console.error(`MCP ${scope} failed: ${name}\n${frames}`);
}

export function createMcpHttp({ tools, deps }: McpServerOptions): McpHttp {
  // Un serveur est construit par demande, les schémas une seule fois.
  const prepared = tools.map((tool) => ({
    tool,
    inputSchema: fromJsonSchema<Record<string, unknown>>(tool.inputSchema),
  }));

  function buildServer({ authInfo }: Pick<McpRequestContext, 'authInfo'>) {
    const auth = authInfo?.extra?.mcp as McpContext | undefined;
    if (!auth) throw new Error('MCP request without context');
    toUserId(auth.userId);
    const server = new McpServer(
      {
        name: `actograph-${auth.door}`,
        title:
          auth.door === 'desktop' ? 'ActoGraph (desktop)' : 'ActoGraph web',
        version: '1.0.0',
      },
      { instructions: SERVER_INSTRUCTIONS },
    );
    for (const { tool, inputSchema } of prepared) {
      server.registerTool(
        tool.name,
        {
          title: tool.title,
          description: tool.description,
          inputSchema,
          annotations: tool.annotations,
        },
        async (input, call): Promise<CallToolResult> => {
          try {
            const ctx = { ...auth, canElicit: canElicit(call) };
            return toResult(await tool.handler(ctx, input, deps), auth.door);
          } catch (error) {
            if (!(error instanceof McpToolError)) logUnknown(tool.name, error);
            return { ...toToolErrorResult(error, auth.door) };
          }
        },
      );
    }
    return server;
  }

  const onerror = (error: Error) => logUnknown('request', error);
  const handler = createMcpHandler(buildServer, { legacy: 'reject', onerror });

  // Le repli intégré au SDK répond toujours par un flux SSE d'un seul message.
  // Même principe sans état, avec une réponse JSON ordinaire.
  async function legacyJson(
    request: Request,
    options?: McpHandlerRequestOptions,
  ): Promise<Response> {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { allow: 'POST' } });
    }
    const server = buildServer({ authInfo: options?.authInfo });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      return await transport.handleRequest(request, options);
    } finally {
      await server.close();
    }
  }

  const node = toNodeHandler(
    {
      fetch: async (request, options) =>
        (await isLegacyRequest(request, options?.parsedBody))
          ? legacyJson(request, options)
          : handler.fetch(request, options),
    },
    { onerror },
  );

  return {
    close: () => handler.close(),
    async handle(req, res, ctx, body) {
      const auth: AuthInfo = {
        // Le SDK n'a pas besoin du jeton : il ne doit pas pouvoir fuiter par lui.
        token: '',
        clientId: ctx.clientId,
        scopes: [],
        extra: { mcp: ctx },
      };
      await node(Object.assign(req, { auth }), res, body);
    },
  };
}
