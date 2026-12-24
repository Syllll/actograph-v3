import type { McpToolDefinition } from '../contracts/tool';
import { listChroniclesTool } from './list-chronicles.tool';
import { READ_TOOLS } from './read';
import { WRITE_TOOLS } from './write';

/** Outils offerts à l'IA. Figurer dans une de ces listes suffit à être enregistré. */
export const MCP_TOOLS: readonly McpToolDefinition[] = [
  listChroniclesTool,
  ...READ_TOOLS,
  ...WRITE_TOOLS,
];
