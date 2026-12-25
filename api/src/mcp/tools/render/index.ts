import type { McpToolDefinition } from '../../contracts/tool';
import { renderGraphTool } from './render-graph.tool';

/** Outils de rendu du graphe. */
export const RENDER_TOOLS: readonly McpToolDefinition[] = [renderGraphTool];
