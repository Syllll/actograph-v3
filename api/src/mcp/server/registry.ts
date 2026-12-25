import type { McpToolDefinition } from '../contracts/tool';

/** Un nom en double masquerait un outil : refusé au démarrage. */
export function createRegistry(
  tools: readonly McpToolDefinition[],
): ReadonlyMap<string, McpToolDefinition> {
  const registry = new Map<string, McpToolDefinition>();
  for (const tool of tools) {
    if (registry.has(tool.name)) {
      throw new Error(`Duplicate MCP tool: ${tool.name}`);
    }
    registry.set(tool.name, tool);
  }
  return registry;
}
