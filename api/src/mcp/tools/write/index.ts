import type { McpToolDefinition } from '../../contracts/tool';
import { addReadingsTool } from './add-readings.tool';
import { createChronicleTool } from './create-chronicle.tool';
import { deleteChroniclesTool } from './delete-chronicles.tool';
import { historyTool } from './history.tool';
import { undoTool } from './undo.tool';

/** Outils d'écriture, et l'historique qui permet de les annuler. */
export const WRITE_TOOLS: readonly McpToolDefinition[] = [
  createChronicleTool,
  addReadingsTool,
  deleteChroniclesTool,
  historyTool,
  undoTool,
];
