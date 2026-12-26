import {
  formatChronicleId,
  formatInterventionId,
  parseChronicleId,
  parseInterventionId,
} from '../../contracts/ids';
import type { McpToolDefinition } from '../../contracts/tool';
import { describeEvicted } from '../../domain/write/write-report';
import { CONFIRMATION_TICKET } from './delete-chronicles.tool';
import { REQUEST_ID } from './reading-schema';

interface Input {
  chronicleId?: string;
  projectId?: string;
  toInterventionId?: string;
  includeLater?: boolean;
  requestId?: string;
  confirmationTicket?: string;
}

export const undoTool: McpToolDefinition<Input> = {
  name: 'undo',
  title: 'Undo AI changes',
  description:
    'Send either projectId (project changes, never touches chronicles) or chronicleId. Undoes the last change made by an AI assistant to a chronicle ("chronique"), or restores a chronicle that an AI assistant moved to the trash ("corbeille"). Called again, it goes one step further back: if the answer is lost, retry with the same "requestId" or with an explicit "toInterventionId", never with a bare second call. Undoing the creation of a chronicle moves it to the trash. To go back further at once, send "toInterventionId" (see history): that intervention and everything after it are undone, which needs "includeLater": true. An undo can itself be undone: send its own "interventionId" as "toInterventionId". If a project would be deleted, if the user has changed the project or chronicle by hand since, if a chronicle that was worked on would go to the trash, or if going back would remove most of the content of the chronicle, the answer has status "confirmation_required" and nothing was changed: show "sayToUser" to the user, stop, and wait for an explicit yes in their next message before calling again with "confirmationTicket".',
  inputSchema: {
    type: 'object',
    properties: {
      projectId: { type: 'string' },
      chronicleId: {
        type: 'string',
        description: 'Id of the chronicle, in the list or in the trash.',
      },
      toInterventionId: {
        type: 'string',
        description:
          'Intervention to undo, from history. By default, the last one still in effect.',
      },
      includeLater: {
        type: 'boolean',
        default: false,
        description:
          'Accept that more recent interventions are undone too. Without it, the call is refused and lists them.',
      },
      requestId: REQUEST_ID,
      confirmationTicket: CONFIRMATION_TICKET,
    },
    oneOf: [{ required: ['chronicleId'] }, { required: ['projectId'] }],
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
    const { door } = ctx;
    if (input.projectId !== undefined)
      return {
        structured: await write.projects.history.assistant(ctx, {
          ...input,
          projectId: input.projectId,
        }),
      };
    const undone = await write.undoer.undo(ctx, {
      tool: 'undo',
      chronicleId: parseChronicleId(door, input.chronicleId),
      toInterventionId:
        input.toInterventionId === undefined
          ? undefined
          : parseInterventionId(door, input.toInterventionId),
      includeLater: input.includeLater,
      requestId: input.requestId,
      input,
      confirmationTicket: input.confirmationTicket,
    });
    const { done, replayed, evicted } = undone;
    const interventionId = formatInterventionId(door, undone.interventionId);
    return {
      structured: {
        status: 'done',
        chronicleId: formatChronicleId(door, undone.chronicleId),
        ...(done && { name: done.name, inTrash: done.state === 'trash' }),
        interventionId,
        ...(done && {
          reverted: done.reverted.map((row) => ({
            id: formatInterventionId(door, row.id),
            tool: row.tool,
            summary: row.summary,
            at: new Date(row.createdAt).toISOString(),
          })),
        }),
        ...(done?.displayChangesReverted && {
          displayChangesReverted: true,
          displayNote: `Colours and display settings also went back to what they were before that change, including any the user has set since: tell the user. To get them back, undo this undo: send "toInterventionId": "${interventionId}".`,
        }),
        ...(evicted && { warnings: describeEvicted(evicted) }),
        ...(replayed && {
          replayed: true,
          message: undone.undone
            ? 'This "requestId" was already applied, and that undo was undone since. Nothing was changed now. To undo again, send a new "requestId".'
            : `This "requestId" was already applied: nothing more was undone${
                done
                  ? ', and this is the answer of the first call'
                  : '. The details of the first answer are no longer kept'
              }.`,
        }),
      },
    };
  },
};
