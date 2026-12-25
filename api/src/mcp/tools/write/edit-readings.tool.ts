import type { McpToolDefinition } from '../../contracts/tool';
import {
  editReadings,
  EditReadingsInput,
} from '../../domain/write/edit-readings';
import { CONFIRMATION_TICKET } from './delete-chronicles.tool';
import {
  closedObject,
  DRY_RUN,
  operation,
  operationList,
  REQUEST_ID,
} from './reading-schema';

const TIME = { type: 'string', maxLength: 40 };
const IDS = {
  type: 'array',
  items: { type: 'integer' },
  minItems: 1,
  description: 'Reading ids from get_readings. Instead of "select".',
};
const SELECT = {
  ...closedObject({
    from: { ...TIME, description: 'First time included.' },
    to: {
      ...TIME,
      description: 'Last time included. A date alone covers the whole day.',
    },
    category: { type: 'string' },
    observable: {
      type: 'string',
      description: 'Also accepts a name found only in the readings.',
    },
    comment: {
      type: 'boolean',
      description: 'true: only comments. false: no comments.',
    },
  }),
  description:
    'Readings that match every filter given; {} means all of them. Start, end and pause readings are never selected.',
};
const OUT_OF_BOUNDS = {
  type: 'string',
  enum: ['extend', 'error'],
  default: 'extend',
  description:
    'When a time falls outside the session: move its start or end ("extend"), or refuse the call ("error").',
};
const selected = { ids: IDS, select: SELECT };

export const editReadingsTool: McpToolDefinition<EditReadingsInput> = {
  name: 'edit_readings',
  title: 'Edit readings',
  description:
    'Corrects readings ("relevés") that already exist: times, observables, comments, notes, deletions, duplicates, or a whole period of a state category. Send all the corrections of one request as "operations" of one call: they are applied in order, all or none, and undone together with undo. Call get_readings first for the ids. If the call is refused, nothing changed and "details.problems" lists every error. Read "warnings" afterwards. If the answer has status "confirmation_required", most of the chronicle would be removed: show "sayToUser" to the user and wait for an explicit yes. To add readings, use add_readings; to rename an observable everywhere, use edit_protocol.',
  inputSchema: {
    type: 'object',
    properties: {
      chronicleId: {
        type: 'string',
        maxLength: 40,
        description: 'Chronicle id, as returned by list_chronicles.',
      },
      operations: operationList([
        operation(
          'update',
          'Change some readings one by one; only the fields sent change.',
          {
            readings: {
              type: 'array',
              minItems: 1,
              items: closedObject(
                {
                  id: { type: 'integer' },
                  time: {
                    ...TIME,
                    description: 'New time, as in add_readings.',
                  },
                  observable: { type: 'string' },
                  comment: {
                    type: 'string',
                    description: 'New text of a comment, without "observable".',
                  },
                  description: {
                    type: 'string',
                    description: 'New note; "" removes it.',
                  },
                },
                ['id'],
              ),
            },
            outOfBounds: OUT_OF_BOUNDS,
          },
          ['readings'],
        ),
        operation(
          'shift',
          'Move readings earlier or later by the same duration.',
          {
            ...selected,
            by: {
              type: 'string',
              maxLength: 40,
              description:
                'Sign and duration: "+90s", "-00:02:00", "+1h". "+1d" keeps the clock time, even when the clocks change.',
            },
            outOfBounds: OUT_OF_BOUNDS,
          },
          ['by'],
        ),
        operation(
          'rename',
          'The selected readings of "observable" become readings of "to", another observable of the protocol. Without a selection: all of them.',
          {
            ...selected,
            observable: { type: 'string' },
            to: { type: 'string' },
          },
          ['observable', 'to'],
        ),
        operation('delete', 'Remove the selected readings.', selected),
        operation(
          'deduplicate',
          'Where the same observable is several times at the same instant, keep the first. Without a selection: the whole chronicle.',
          selected,
        ),
        operation(
          'replaceRange',
          'Replace what a state category contains from "from" (included) to "to" (excluded). The states before and after the period are kept.',
          {
            category: { type: 'string' },
            from: TIME,
            to: TIME,
            readings: {
              type: 'array',
              description: 'The new states of the period, possibly none.',
              items: closedObject(
                {
                  time: TIME,
                  observable: { type: 'string' },
                  description: { type: 'string' },
                },
                ['time', 'observable'],
              ),
            },
            outOfBounds: OUT_OF_BOUNDS,
          },
          ['category', 'from', 'to', 'readings'],
        ),
      ]),
      timeZone: {
        type: 'string',
        description:
          'IANA time zone of the times sent, only for a chronicle that has none stored (see "timeZoneSource" in get_chronicle).',
      },
      requestId: REQUEST_ID,
      dryRun: DRY_RUN,
      confirmationTicket: CONFIRMATION_TICKET,
    },
    required: ['chronicleId', 'operations'],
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
    return { structured: await editReadings(ctx, input, deps) };
  },
};
