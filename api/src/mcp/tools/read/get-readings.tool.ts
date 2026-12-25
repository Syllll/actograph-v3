import { READING_TYPES } from '../../domain/read/readings-page';
import type { ReadingsRequest } from '../../domain/read/readings-page';
import type { McpToolDefinition } from '../../contracts/tool';
import { CHRONICLE_ID, FROM, NAME, READ_ONLY, TO } from './shared';

export const getReadingsTool: McpToolDefinition<
  ReadingsRequest & { id: string }
> = {
  name: 'get_readings',
  title: 'Get readings',
  description:
    'Lists the readings ("relevés") of one chronicle in time order, by pages: observables ("data"), session start and stop, pauses, and comments (observable names starting with "#"). Each has its id, its local time in the time zone of the chronicle with the exact instant, or its elapsed time in chronometer mode. "outside" is present when a reading is outside the session and therefore ignored by the graph and the statistics. "matching" counts what the filters keep: "dataReadings" (what the user noted, comments included), "markers" (start, stop and pauses) and "rows" (both). For long lists prefer format "csv", about three times smaller. For durations and percentages use get_statistics: never compute them from this list.',
  inputSchema: {
    type: 'object',
    properties: {
      id: CHRONICLE_ID,
      from: FROM,
      to: TO,
      category: {
        ...NAME,
        description:
          'Keep only the readings of this category ("catégorie"). Case and accents are ignored.',
      },
      observable: {
        ...NAME,
        description:
          'Keep only the readings of this observable. Case and accents are ignored.',
      },
      types: {
        type: 'array',
        minItems: 1,
        maxItems: READING_TYPES.length,
        items: { type: 'string', enum: READING_TYPES },
        description: 'Keep only these types of readings.',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 1000,
        default: 200,
        description:
          'Maximum number of readings. A page may hold fewer when their texts are long; "nextCursor" then continues.',
      },
      cursor: {
        type: 'string',
        maxLength: 40,
        description:
          '"nextCursor" of the previous page, with the same filters.',
      },
      format: {
        type: 'string',
        enum: ['json', 'csv'],
        default: 'json',
        description:
          '"json": one object per reading. "csv": comma-separated text with a header line, in the "csv" field.',
      },
    },
    required: ['id'],
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  kind: 'read',
  handler: async (ctx, { id, ...request }, { read }) => ({
    structured: await read.readings(ctx, id, request),
  }),
};
