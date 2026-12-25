import type { McpToolDefinition } from '../../contracts/tool';
import {
  CREATABLE_TYPES,
  createChronicle,
  CreateChronicleInput,
} from '../../domain/write/create-chronicle';
import {
  DRY_RUN,
  GROUP,
  KIND,
  protocolBasis,
  READING_ROWS,
  REQUEST_ID,
} from './reading-schema';

export const createChronicleTool: McpToolDefinition<CreateChronicleInput> = {
  name: 'create_chronicle',
  title: 'Create a chronicle',
  description:
    'Creates a complete chronicle ("chronique") in ONE call: protocol ("protocole": categories and their observables), session and all the readings ("relevés"). The protocol is decided with the user, never invented for them: "protocolBasis" says how, and a call with "protocol" is refused without it (actograph_guide, topic "protocol"). Clean the notes of the user first: typos, one spelling per observable, dates. Observable names must be unique in the whole protocol. Everything is checked before anything is written: if the call is refused, nothing was created, and "details.problems" lists every error with its place in your arrays. Afterwards read "warnings" and check that "excludedFromAnalysis.count" is 0. It can be undone with undo. To add readings to an existing chronicle, use add_readings.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Name of the chronicle.' },
      description: {
        type: 'string',
        description:
          'Free text. For a protocol built with the user: their goal and hypotheses, in their language.',
      },
      mode: {
        type: 'string',
        enum: ['calendar', 'chronometer'],
        description:
          '"calendar": real dates and times. "chronometer": time elapsed since the start.',
      },
      timeZone: {
        type: 'string',
        description:
          'Calendar mode: IANA time zone of the place observed, such as "Europe/Paris". Required on the website; on the desktop, the zone of the computer by default.',
      },
      type: {
        type: 'string',
        enum: [...CREATABLE_TYPES],
        default: 'manual',
        description:
          'Keep "manual" for notes typed afterwards. "parcours": life or career course over years, drawn as friezes (calendar). "direct" (calendar) and "chronometer": empty chronicles that the user will record live.',
      },
      protocol: {
        type: 'array',
        minItems: 1,
        description:
          'Categories, in display order. Required unless "copyProtocolFrom" is sent.',
        items: {
          type: 'object',
          properties: {
            category: { type: 'string', description: 'Name of the category.' },
            kind: KIND,
            description: { type: 'string' },
            group: GROUP,
            observables: {
              type: 'array',
              minItems: 1,
              description:
                'Observables, in display order: names, or objects with a description.',
              items: {
                anyOf: [
                  { type: 'string' },
                  {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      description: { type: 'string' },
                    },
                    required: ['name'],
                    additionalProperties: false,
                  },
                ],
              },
            },
          },
          required: ['category', 'kind', 'observables'],
          additionalProperties: false,
        },
      },
      protocolBasis: protocolBasis('with "protocol"'),
      copyProtocolFrom: {
        type: 'string',
        maxLength: 40,
        description:
          'Instead of "protocol": id of a chronicle whose protocol is copied, with its colours and groups and without its readings.',
      },
      session: {
        type: 'object',
        description:
          'Start and end of the observation, in the same formats as "time". By default the first and the last reading. Send the real end when it is known: otherwise the last state lasts 0 seconds.',
        properties: {
          start: { type: 'string', maxLength: 40 },
          end: { type: 'string', maxLength: 40 },
        },
        additionalProperties: false,
      },
      readings: READING_ROWS,
      requestId: REQUEST_ID,
      dryRun: DRY_RUN,
    },
    required: ['name', 'mode'],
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
    return { structured: await createChronicle(ctx, input, deps) };
  },
};
