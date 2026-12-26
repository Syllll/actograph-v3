import { PROJECT_TOOLS } from './projects';
import type { McpToolDefinition } from '../contracts/tool';
import { listChroniclesTool } from './list-chronicles.tool';
import { READ_TOOLS } from './read';
import { RENDER_TOOLS } from './render';
import { WRITE_TOOLS } from './write';

/** Outils offerts à l'IA. Figurer dans une de ces listes suffit à être enregistré. */
export const MCP_TOOLS: readonly McpToolDefinition[] = [
  listChroniclesTool,
  ...READ_TOOLS,
  ...RENDER_TOOLS,
  ...WRITE_TOOLS,
  ...PROJECT_TOOLS,
];
