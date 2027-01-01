import type { McpToolDefinition } from '../../contracts/tool';
import { CHRONICLE_ID, READ_ONLY } from './shared';

export const getChronicleTool: McpToolDefinition<{ id: string }> = {
  name: 'get_chronicle',
  title: 'Get a chronicle',
  description:
    'Describes one chronicle ("chronique"): type, time zone, session start and end, recording state, protocol ("protocole": categories and observables with their ids, kind "state" or "event", order and colours, number of readings of each, the group of a category if it has one, and what was set with "setDisplay": "strokeWidth", "backgroundPattern" and "showLabel" of a category, which its observables follow unless they have their own, "displayMode", "targetCategory" or "targetGroup"; "groups" then lists the groups of categories in the order of the graph, which draws the categories without a group first), "graph" (display settings of the graph that differ from the default, with the names used in edit_chronicle; absent if none), annotations (each with its shape and colour, "rows" when a zone covers chosen rows, "offset", in pixels, where the frame of a note is from its tip, or the height given to an "arrow" or "span", as in edit_chronicle, and "hidden" when the user hid it from the graph; "visible": false when all are hidden; "summary" is the user\'s own text and "legend" the names they gave to shapes and colours, both only if written; shapes and colours have no other meaning, so never invent one), and a summary of the readings ("relevés"): "dataReadings" is what the user noted, comments included; "comments" says how many of these are comments; "markers" counts the start, stop and pause rows apart. It also says how many rows are ignored by the analysis because they are outside the session. Call it before adding readings, to know the exact names. It does not return the readings themselves: use get_readings. "contentHash" changes when the content changes, not when the display does.',
  inputSchema: {
    type: 'object',
    properties: { id: CHRONICLE_ID },
    required: ['id'],
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  kind: 'read',
  handler: async (ctx, { id }, { read }) => ({
    structured: await read.describe(ctx, id),
  }),
};
