import type { McpServerOptions, McpHttp } from './sdk';

/**
 * Le SDK (2 Mo, zod compris) n'est chargé qu'à la première demande MCP. Seuls
 * les types de `./sdk` peuvent être importés ailleurs ; TypeScript les efface.
 */
export async function loadSdk(options: McpServerOptions): Promise<McpHttp> {
  const { createMcpHttp } = await import('./sdk');
  return createMcpHttp(options);
}
