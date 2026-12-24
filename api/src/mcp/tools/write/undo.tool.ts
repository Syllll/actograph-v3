import {
  formatChronicleId,
  formatInterventionId,
  parseChronicleId,
  parseInterventionId,
} from '../../contracts/ids';
import type { McpToolDefinition } from '../../contracts/tool';
import { CONFIRMATION_TICKET } from './delete-chronicles.tool';

interface Input {
  chronicleId: string;
  toInterventionId?: string;
  includeLater?: boolean;
  confirmationTicket?: string;
}

export const undoTool: McpToolDefinition<Input> = {
  name: 'undo',
  title: 'Undo AI changes',
  description:
    'Undoes the last change made by an AI assistant to a chronicle ("chronique"), or restores a chronicle that an AI assistant moved to the trash ("corbeille"). Called again, it goes one step further back. Undoing the creation of a chronicle moves it to the trash. To go back further at once, send "toInterventionId" (see history): that intervention and everything after it are undone, which needs "includeLater": true. An undo can itself be undone: send its own "interventionId" as "toInterventionId". If the user has changed the chronicle by hand since, the answer has status "confirmation_required" and nothing was changed: show "sayToUser" to the user, stop, and wait for an explicit yes in their next message before calling again with "confirmationTicket".',
  inputSchema: {
    type: 'object',
    properties: {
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
      confirmationTicket: CONFIRMATION_TICKET,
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
  async handler(ctx, input, { write }) {
    const { door } = ctx;
    const undone = await write.undoer.undo(ctx, {
      tool: 'undo',
      chronicleId: parseChronicleId(door, input.chronicleId),
      toInterventionId:
        input.toInterventionId === undefined
          ? undefined
          : parseInterventionId(door, input.toInterventionId),
      includeLater: input.includeLater,
      confirmationTicket: input.confirmationTicket,
    });
    return {
      structured: {
        status: 'done',
        chronicleId: formatChronicleId(door, undone.chronicleId),
        name: undone.name,
        inTrash: undone.state === 'trash',
        interventionId: formatInterventionId(door, undone.interventionId),
        reverted: undone.reverted.map((row) => ({
          id: formatInterventionId(door, row.id),
          tool: row.tool,
          summary: row.summary,
          at: new Date(row.createdAt).toISOString(),
        })),
      },
    };
  },
};
