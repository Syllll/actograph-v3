import {
  formatChronicleId,
  formatProjectId,
  formatInterventionId,
  parseChronicleId,
} from '../../contracts/ids';
import type { McpToolDefinition } from '../../contracts/tool';
import { describeEvicted } from '../../domain/write/write-report';

interface Input {
  ids: string[];
  confirmationTicket?: string;
}

export const CONFIRMATION_TICKET = {
  type: 'string',
  maxLength: 100,
  description:
    'Only after a "confirmation_required" answer, and only once the user has said yes: the "confirmationTicket" of that answer. Valid 10 minutes, once, for the same arguments. Never send it on your own initiative: the yes must come from the user, in a message written after the question.',
};

export const deleteChroniclesTool: McpToolDefinition<Input> = {
  name: 'delete_chronicles',
  title: 'Delete chronicles',
  description:
    'Moves one or more chronicles ("chroniques") to the trash ("corbeille"). Always requires the agreement of the user. If the answer has status "confirmation_required", nothing was deleted: show "sayToUser" to the user, stop, and wait for an explicit yes in their next message before calling again with "confirmationTicket". A request to delete made earlier in the conversation does not replace that yes. Send all the chronicles of one request together, so that the user is asked once. A deleted chronicle can be restored with undo for 30 days.',
  inputSchema: {
    type: 'object',
    properties: {
      ids: {
        type: 'array',
        items: { type: 'string' },
        minItems: 1,
        maxItems: 50,
        description: 'Chronicle ids, as returned by list_chronicles.',
      },
      confirmationTicket: CONFIRMATION_TICKET,
    },
    required: ['ids'],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  kind: 'write',
  async handler(ctx, input, { write }) {
    const { deleted, evicted } = await write.writer.remove(ctx, {
      tool: 'delete_chronicles',
      chronicleIds: input.ids.map((id) => parseChronicleId(ctx.door, id)),
      confirmationTicket: input.confirmationTicket,
    });
    return {
      structured: {
        status: 'done',
        deleted: deleted.map((chronicle) => ({
          id: formatChronicleId(ctx.door, chronicle.chronicleId),
          name: chronicle.name,
          readingCount: chronicle.readingCount,
          ...(chronicle.projects.length && {
            projects: chronicle.projects.map((p) => ({
              projectId: formatProjectId(ctx.door, p.id),
              name: p.name,
            })),
          }),
          interventionId: formatInterventionId(
            ctx.door,
            chronicle.interventionId,
          ),
        })),
        howToRestore: 'Call undo with the id of the chronicle.',
        ...(evicted && { warnings: describeEvicted(evicted) }),
      },
    };
  },
};
