import type { McpToolDefinition } from '../../contracts/tool';
import { loadView } from '../../domain/read/chronicle-view';
import { describeChronicle } from '../../domain/read/describe-chronicle';
import { CHRONICLE_ID, READ_ONLY } from './shared';

export const getChronicleTool: McpToolDefinition<{ id: string }> = {
  name: 'get_chronicle',
  title: 'Get a chronicle',
  description:
    'Describes one chronicle ("chronique"): type, time zone, session start and end, recording state, protocol ("protocole": categories and observables with their ids, kind "state" or "event", order and colours, number of readings of each), annotations, and a summary of the readings ("relevés"), including how many are ignored by the analysis because they are outside the session. Call it before adding readings, to know the exact names. It does not return the readings themselves: use get_readings. "contentHash" changes when the content changes, not when the display does.',
  inputSchema: {
    type: 'object',
    properties: { id: CHRONICLE_ID },
    required: ['id'],
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  kind: 'read',
  async handler(ctx, { id }, deps) {
    const view = await loadView(ctx, deps, id);
    return { structured: describeChronicle(view, new Date()) };
  },
};
