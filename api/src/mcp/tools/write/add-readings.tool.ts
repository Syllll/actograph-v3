import type { McpToolDefinition } from '../../contracts/tool';
import { addReadings, AddReadingsInput } from '../../domain/write/add-readings';
import {
  DRY_RUN,
  GROUP,
  KIND,
  protocolBasis,
  READING_ROWS,
  REQUEST_ID,
} from './reading-schema';

export const addReadingsTool: McpToolDefinition<AddReadingsInput> = {
  name: 'add_readings',
  title: 'Add readings',
  description:
    'Adds readings ("relevés") to an existing chronicle ("chronique"), all in one call. Call get_chronicle first for the observable names and the time zone. Everything is checked before anything is written: if the call is refused, nothing was added, and "details.problems" lists every error with its place in "readings". The start and end of the session are moved when needed so that every new reading counts; "session.changed" says so. Afterwards read "warnings" and check that "excludedFromAnalysis.count" is 0. New categories are decided with the user: "newCategories" is refused without "protocolBasis". It does not change or remove existing readings. It can be undone with undo.',
  inputSchema: {
    type: 'object',
    properties: {
      chronicleId: {
        type: 'string',
        maxLength: 40,
        description: 'Chronicle id, as returned by list_chronicles.',
      },
      readings: { ...READING_ROWS, minItems: 1 },
      timeZone: {
        type: 'string',
        description:
          'IANA time zone of the times sent, only for a chronicle that has none stored (see "timeZoneSource" in get_chronicle).',
      },
      onUnknownObservable: {
        type: 'string',
        enum: ['error', 'add'],
        default: 'error',
        description:
          'What to do with an observable that is not in the protocol. "error": refuse the call and suggest close names. "add": add it to the "category" given on its row.',
      },
      newCategories: {
        type: 'array',
        description:
          'With "onUnknownObservable": "add", the categories to create for new observables.',
        items: {
          type: 'object',
          properties: {
            category: { type: 'string', description: 'Name of the category.' },
            kind: KIND,
            description: { type: 'string' },
            group: GROUP,
          },
          required: ['category', 'kind'],
          additionalProperties: false,
        },
      },
      protocolBasis: protocolBasis('with "newCategories"'),
      outOfBounds: {
        type: 'string',
        enum: ['extend', 'error'],
        default: 'extend',
        description:
          'Readings before the start or after the end of the session. "extend": move the start or the end. "error": refuse the call.',
      },
      requestId: REQUEST_ID,
      dryRun: DRY_RUN,
    },
    required: ['chronicleId', 'readings'],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  kind: 'write',
  async handler(ctx, input, deps) {
    return { structured: await addReadings(ctx, input, deps) };
  },
};
