import {
  ANNOTATION_COLORS,
  ANNOTATION_LEGEND_NAME_MAX_LENGTH,
  ANNOTATION_SHAPES,
  ANNOTATIONS_SUMMARY_MAX_LENGTH,
} from '@actograph/core';
import type { McpToolDefinition } from '../../contracts/tool';
import { CREATABLE_TYPES } from '../../domain/write/create-chronicle';
import {
  editChronicle,
  EditChronicleInput,
} from '../../domain/write/edit-chronicle';
import { closedObject, DRY_RUN, REQUEST_ID } from './reading-schema';

const TIME = { type: 'string', maxLength: 40 };
const SHAPES = Object.values(ANNOTATION_SHAPES).flat();
const names = (ids: readonly string[]) =>
  closedObject(Object.fromEntries(ids.map((id) => [id, { type: 'string' }])));
const annotation = {
  at: { ...TIME, description: 'Time of a note, or start of a zone.' },
  to: { ...TIME, description: 'End of a zone.' },
  text: { type: 'string', description: '1 to 500 characters.' },
  observable: {
    type: 'string',
    description: 'Observable whose row it points at.',
  },
  show: {
    type: 'string',
    enum: ['always', 'hover'],
    description: 'Note only: always visible, or on hover.',
  },
  shape: {
    type: 'string',
    enum: SHAPES,
    description: `Note: ${ANNOTATION_SHAPES.note.join(
      ', ',
    )}. Zone: ${ANNOTATION_SHAPES.zone.join(', ')}. The first is the default.`,
  },
  color: {
    type: 'string',
    enum: [...ANNOTATION_COLORS],
    description: `Default: ${ANNOTATION_COLORS[0]}.`,
  },
  hidden: {
    type: 'boolean',
    description: 'true: kept in the list, left out of the graph and images.',
  },
};
const CATEGORY =
  'Category whose row it points at. Without it: the whole graph.';

export const editChronicleTool: McpToolDefinition<EditChronicleInput> = {
  name: 'edit_chronicle',
  title: 'Edit a chronicle',
  description:
    'Changes a chronicle ("chronique") itself: its name, description, type or time zone, the annotations on its graph, and the missing end of a recording. Everything sent is applied together or not at all, and undone together with undo. Times are read like in add_readings, in the time zone the chronicle has after this call. If the call is refused, nothing changed and "details.problems" lists every error. Read "warnings" afterwards. Readings are changed with edit_readings, categories and observables with edit_protocol.',
  inputSchema: {
    type: 'object',
    properties: {
      chronicleId: {
        type: 'string',
        maxLength: 40,
        description: 'Chronicle id, as returned by list_chronicles.',
      },
      set: closedObject({
        name: { type: 'string' },
        description: { type: 'string', description: '"" removes it.' },
        timeZone: {
          type: 'string',
          description:
            'IANA name such as "Europe/Paris". It changes the hours shown, never the instants stored; the answer gives the first reading before and after.',
        },
        type: {
          type: 'string',
          enum: [...CREATABLE_TYPES],
          description:
            'Type of the chronicle, as in create_chronicle. Refused when its content does not allow it, for example between dates and elapsed times once it has readings, or from readings typed by hand to live recording. Only the user can make a video chronicle.',
        },
      }),
      annotations: {
        ...closedObject({
          add: {
            type: 'array',
            items: closedObject(
              {
                kind: { type: 'string', enum: ['note', 'zone'] },
                ...annotation,
                category: { type: 'string', description: CATEGORY },
              },
              ['kind', 'at', 'text'],
            ),
          },
          update: {
            type: 'array',
            description: 'Only the fields sent change.',
            items: closedObject(
              {
                id: { type: 'string' },
                ...annotation,
                category: {
                  type: ['string', 'null'],
                  description: 'Same; null: the whole graph.',
                },
              },
              ['id'],
            ),
          },
          remove: {
            type: 'array',
            items: { type: 'string' },
            description: 'Annotation ids, from get_chronicle.',
          },
          summary: {
            type: 'string',
            description: `The user's own summary of the annotations, at most ${ANNOTATIONS_SUMMARY_MAX_LENGTH} characters. It replaces the whole text; "" clears it.`,
          },
          legend: {
            ...closedObject({
              shapes: names(SHAPES),
              colors: names(ANNOTATION_COLORS),
            }),
            description: `Names the user gives to shapes and colours, at most ${ANNOTATION_LEGEND_NAME_MAX_LENGTH} characters each. Only the names sent change; "" restores the default name.`,
          },
        }),
        description:
          'Annotations of the graph: a "note" at one time, a "zone" over a period. They change neither the readings nor the statistics. Shapes and colours have no built-in meaning: the user may name them in the legend; never invent a meaning.',
      },
      closeRecording: {
        ...closedObject({
          end: {
            ...TIME,
            description:
              'When the observation ended. Default: the last reading.',
          },
        }),
        description:
          'Add the missing end of a chronicle whose recording was never stopped, or that has no end. {} uses the last reading.',
      },
      requestId: REQUEST_ID,
      dryRun: DRY_RUN,
    },
    required: ['chronicleId'],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  kind: 'write',
  async handler(ctx, input, deps) {
    return { structured: await editChronicle(ctx, input, deps) };
  },
};
