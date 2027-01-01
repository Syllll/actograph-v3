import {
  ANNOTATION_COLORS,
  ANNOTATION_LEGEND_NAME_MAX_LENGTH,
  ANNOTATION_SHAPES,
  ANNOTATIONS_SUMMARY_MAX_LENGTH,
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  GRAPH_AXIS_UNITS,
  GRAPH_FRIEZE_LABEL_MODES,
  MAX_GRAPH_FRIEZE_HEIGHT,
  MIN_GRAPH_FRIEZE_HEIGHT,
} from '@actograph/core';
import type { McpToolDefinition } from '../../contracts/tool';
import { MAX_ZONE_ROWS } from '../../domain/write/annotation-edits';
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
/** Au-delà de tout écran ; le graphe garde de toute façon le cadre dans l'image. */
const PIXELS = { type: 'number', minimum: -2000, maximum: 2000 };
const annotation = {
  at: { ...TIME, description: 'Time of a note, or start of a zone.' },
  to: { ...TIME, description: 'End of a zone.' },
  text: { type: 'string', description: '1 to 500 characters.' },
  observable: {
    type: 'string',
    description:
      'Observable whose row it points at. A zone still covers the whole category: for one observable, use "rows".',
  },
  rows: {
    type: 'array',
    description: `Zone only, instead of "category" and "observable": the rows it covers, 1 to ${MAX_ZONE_ROWS}, each a whole category or one observable of it. It is drawn from the highest to the lowest of them on the graph; a hidden or deleted category is ignored. "arrow" and "span" take the same height.`,
    items: closedObject(
      {
        category: { type: 'string', minLength: 1 },
        observable: { type: 'string' },
      },
      ['category'],
    ),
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
  offset: {
    ...closedObject({
      dx: {
        ...PIXELS,
        description: 'Note only. Positive: to the right.',
      },
      dy: { ...PIXELS, description: 'Negative: higher. Positive: lower.' },
    }),
    type: ['object', 'null'],
    description:
      'Where it is drawn, in pixels, as when the user drags it. It changes neither the time nor the row it points at. Note: from its tip to the centre of its frame; default {"dx": 0, "dy": -56}, just above the tip. To uncover a label or another note, change this, never "at". "arrow" or "span": "dy" only, from the row it points at (the first of its "rows") to its middle; it then has its own height instead of that of its rows. Not for a "band". The part not sent keeps its value; null: back to the default place. The frame always stays inside the image: check with render_graph.',
  },
};
const CATEGORY =
  'Category whose row it points at. Without it: the whole graph.';

export const editChronicleTool: McpToolDefinition<EditChronicleInput> = {
  name: 'edit_chronicle',
  title: 'Edit a chronicle',
  description:
    'Changes a chronicle ("chronique") itself: its name, description, type or time zone, the annotations on its graph, the display settings of the graph, and the missing end of a recording. Everything sent is applied together or not at all, and undone together with undo. Times are read like in add_readings, in the time zone the chronicle has after this call. If the call is refused, nothing changed and "details.problems" lists every error. Read "warnings" afterwards. Readings are changed with edit_readings, categories and observables, with their colours and drawing, with edit_protocol. Change the display or add annotations only when the user asks.',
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
            description:
              'Only the fields sent change. "rows" replaces the rows covered and removes the "offset" of an arrow; "category" or "observable" alone goes back to one row.',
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
          visible: {
            type: 'boolean',
            description:
              'false: none is shown on the graph and images, all are kept. true: shown, except those with "hidden".',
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
      graph: {
        ...closedObject({
          friezeHeight: {
            type: 'integer',
            description: `Height of the friezes ("frises") in pixels, ${MIN_GRAPH_FRIEZE_HEIGHT} to ${MAX_GRAPH_FRIEZE_HEIGHT}. Default: ${DEFAULT_GRAPH_FRIEZE_HEIGHT}.`,
          },
          friezeLabels: {
            type: 'string',
            enum: [...GRAPH_FRIEZE_LABEL_MODES],
            description:
              'Names of the observables on friezes. "off" (default): none. "auto": inside, or above or below when there is no room. "inside": only where they fit.',
          },
          axisUnit: {
            type: 'string',
            enum: [...GRAPH_AXIS_UNITS],
            description:
              'Unit of the time axis; "auto" by default. Dates only, not elapsed times.',
          },
          axisOrigin: {
            type: ['string', 'null'],
            maxLength: 40,
            description:
              'Start the axis earlier than the session: a date alone (that day at midnight) or a time. null: at the start of the session. Dates only, not elapsed times.',
          },
          period: {
            ...closedObject({ from: TIME, to: TIME }, ['from', 'to']),
            type: ['object', 'null'],
            description:
              'Zoom saved with the chronicle: the period the graph shows. A date alone means the whole day. null: everything.',
          },
        }),
        description:
          'Display settings of the graph, as in the "Affichage" menu of ActoGraph. They change neither the readings nor the statistics. Only the fields sent change.',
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
