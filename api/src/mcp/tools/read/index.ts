import type { McpToolDefinition } from '../../contracts/tool';
import { actographGuideTool } from './actograph-guide.tool';
import { exportChronicleTool } from './export-chronicle.tool';
import { getChronicleTool } from './get-chronicle.tool';
import { getReadingsTool } from './get-readings.tool';
import { getStatisticsTool } from './get-statistics.tool';

/** Outils de lecture. */
export const READ_TOOLS: readonly McpToolDefinition[] = [
  actographGuideTool,
  getChronicleTool,
  getReadingsTool,
  getStatisticsTool,
  exportChronicleTool,
];
