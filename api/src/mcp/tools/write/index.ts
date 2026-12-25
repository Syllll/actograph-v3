import type { McpToolDefinition } from '../../contracts/tool';
import { addReadingsTool } from './add-readings.tool';
import { createChronicleTool } from './create-chronicle.tool';
import { deleteChroniclesTool } from './delete-chronicles.tool';
import { editChronicleTool } from './edit-chronicle.tool';
import { editProtocolTool } from './edit-protocol.tool';
import { editReadingsTool } from './edit-readings.tool';
import { historyTool } from './history.tool';
import { undoTool } from './undo.tool';

/** Outils d'écriture, et l'historique qui permet de les annuler. */
export const WRITE_TOOLS: readonly McpToolDefinition[] = [
  createChronicleTool,
  addReadingsTool,
  editReadingsTool,
  editProtocolTool,
  editChronicleTool,
  deleteChroniclesTool,
  historyTool,
  undoTool,
];
