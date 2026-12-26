import {
  formatChronicleId,
  formatProjectId,
  parseProjectId,
  formatProjectChange,
  formatInterventionId,
  parseChronicleId,
} from '../../contracts/ids';
import type { McpToolDefinition } from '../../contracts/tool';

interface Input {
  chronicleId?: string;
  projectId?: string;
  limit?: number;
}

export const historyTool: McpToolDefinition<Input> = {
  name: 'history',
  title: 'History of AI changes',
  description:
    'Lists the changes made to projects and chronicles by AI assistants ("interventions"), most recent first, and the chronicles that AI assistants moved to the trash ("corbeille"). Use it before undo, to find what can be undone. It does not show what the user changed or deleted by hand in ActoGraph. The list goes back 30 days; "canUndo" says what can still be undone: the last 30 changes of each chronicle, and every large removal. "protocolBasis" is what was declared when categories were created: who decided the protocol, the goal and the hypotheses of the user.',
  inputSchema: {
    type: 'object',
    properties: {
      projectId: { type: 'string' },
      chronicleId: {
        type: 'string',
        description: 'Keep only this chronicle. All chronicles by default.',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 100,
        default: 20,
        description: 'Maximum number of interventions to return.',
      },
    },
    not: { required: ['projectId', 'chronicleId'] },
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  kind: 'read',
  async handler(ctx, input, { write }) {
    const { door, userId, clientName } = ctx;
    const limit = input.limit ?? 20;
    const projects =
      input.chronicleId !== undefined
        ? []
        : await write.projects.history.list(
            userId,
            limit,
            input.projectId === undefined
              ? undefined
              : parseProjectId(door, input.projectId),
          );
    const { interventions, trash } =
      input.projectId !== undefined
        ? { interventions: [], trash: [] }
        : await write.history.forAssistant(userId, {
            chronicleId:
              input.chronicleId === undefined
                ? undefined
                : parseChronicleId(door, input.chronicleId),
            limit: input.limit ?? 20,
            clientName,
          });
    return {
      structured: {
        interventions: [
          ...projects.map(({ row, view, plan }) => ({
            id: formatProjectChange(door, row.id),
            projectId: formatProjectId(door, row.projectId),
            projectName: view.projectName,
            at: new Date(row.createdAt).toISOString(),
            by: row.clientName,
            tool: row.tool,
            kind: row.kind,
            summary: row.summary,
            status: view.status,
            canUndo: !!plan?.available,
            ...(plan && {
              undoNeedsConfirmation: plan.needsConfirmation,
              undoAlsoReverts: plan.later.map((x) =>
                formatProjectChange(door, x.id),
              ),
            }),
          })),
          ...interventions.map(({ plan, ...row }) => ({
            id: formatInterventionId(door, row.id),
            chronicleId: formatChronicleId(door, row.observationId),
            chronicleName: row.chronicleName,
            at: new Date(row.createdAt).toISOString(),
            by: row.clientName,
            tool: row.tool,
            kind: row.kind,
            summary: row.summary,
            ...(row.protocolBasis && { protocolBasis: row.protocolBasis }),
            status: row.status,
            canUndo: plan !== null,
            ...(plan && {
              undoNeedsConfirmation: plan.needsConfirmation,
              undoAlsoReverts: plan.later.map(({ id }) =>
                formatInterventionId(door, id),
              ),
            }),
          })),
        ]
          .sort((a, b) => b.at.localeCompare(a.at))
          .slice(0, limit),
        trash: trash.map((chronicle) => ({
          chronicleId: formatChronicleId(door, chronicle.chronicleId),
          name: chronicle.name,
          deletedAt: chronicle.deletedAt.toISOString(),
          interventionId: formatInterventionId(door, chronicle.interventionId),
        })),
      },
    };
  },
};
