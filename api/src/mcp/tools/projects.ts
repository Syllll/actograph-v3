import { McpToolDefinition } from '../contracts/tool';
import type { EditRequest } from '../domain/projects/edits';
import type { Page, Report } from '../domain/projects/report';
import { STUDENT_NOTICE } from './read/get-statistics.tool';
import { READ_ONLY } from './read/shared';

const text = { type: 'string' };
const projectId = { ...text, description: 'From list_projects, e.g. desk-p1.' };
const page = {
  offset: { type: 'integer', minimum: 0 },
  limit: { type: 'integer', minimum: 1, maximum: 300 },
};
function read<T>(
  name: string,
  title: string,
  description: string,
  properties: Record<string, Record<string, unknown>>,
  handler: McpToolDefinition<T>['handler'],
): McpToolDefinition<T> {
  return {
    name,
    title,
    description,
    inputSchema: {
      type: 'object',
      properties,
      additionalProperties: false,
      ...(properties.projectId && { required: ['projectId'] }),
    },
    annotations: READ_ONLY,
    kind: 'read',
    handler,
  };
}

const edit: McpToolDefinition<EditRequest> = {
  name: 'edit_project',
  title: 'Change a project',
  description:
    'Create, edit, copy or delete a project (projet). Never changes chronicles. Send name for create/copy, projectId and current revision from get_project except for create. Operations on create/edit run in order, all or none. Read actograph_guide topic projects first. Ask the user whether they only want to see chronicles together or compare them, what they compare, which chronicle goes in which group, which one counts when two observers recorded one session, and whether two names mean the same thing. Never guess. Only deletion needs confirmation: show sayToUser and wait for a new explicit yes before retrying with confirmationTicket.',
  kind: 'write',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['action'],
    properties: {
      action: { enum: ['create', 'edit', 'copy', 'delete'], type: 'string' },
      projectId,
      revision: text,
      name: text,
      operations: {
        type: 'array',
        maxItems: 50,
        items: {
          type: 'object',
          description:
            'Partial project edit: name, description, add/remove (chronicle ids), criteria (comparisons with their groups), groupBy, assignments (group of each chronicle), session (several observers, the reference counts), separate (different situations), ungrouped (duo or none, when there are no groups), order (all chronicle ids, top to bottom), settings, display (scale: graph height, 30 to 100%), link or split. See guide for shapes and replacement rules.',
        },
      },
      requestId: text,
      dryRun: { type: 'boolean' },
      confirmationTicket: text,
    },
  },
  handler: async (ctx, input, { write }) => ({
    structured: await write.projects.edit(ctx, input),
  }),
};

export const PROJECT_TOOLS = [
  read<Page & { chronicleId?: string }>(
    'list_projects',
    'List projects',
    'List projects (projets), which show chronicles together, compared in groups or not, optionally containing one chronicle. Continue with offset=nextOffset.',
    { chronicleId: text, ...page },
    async (ctx, input, { write }) => ({
      structured: await write.projects.list(ctx, input),
    }),
  ),
  read<Report>(
    'get_project',
    'Read a project',
    'Read a project: what it shows (in "comparison": a situation compared in groups, or "none" for chronicles seen together without comparing), its groups, chronicles with their status, combined protocol, matches and the questions to ask the user (duplicates, nameQuestions). Continue all lists with offset=nextOffset.',
    { projectId, ...page },
    async (ctx, input, { write }) => ({
      structured: await write.projects.read(ctx, input),
    }),
  ),
  read<Report>(
    'get_project_statistics',
    'Compare chronicles in a project',
    'For each observable, in protocol order: values of each group, one per chronicle, and a landmark saying whether they mix. It is no verdict and no ranking: let the user choose what to look at. Read warnings. Optional category key and one of after, condition, cutBy with tracked, or second (chronicle id) with tolerance in seconds. Use keys from get_project. Continue all lists with offset=nextOffset.',
    {
      projectId,
      ...page,
      groupBy: { type: ['string', 'null'] },
      category: text,
      after: text,
      condition: text,
      cutBy: text,
      tracked: { type: 'array', items: text },
      second: text,
      tolerance: { type: 'integer', minimum: 0, maximum: 60 },
    },
    async (ctx, input, { write }) => ({
      structured: {
        ...(await write.projects.read(ctx, input, true)),
        ...(ctx.access !== 'professional' && STUDENT_NOTICE),
      },
    }),
  ),
  read<Report>(
    'export_project',
    'Export a project',
    'Complete .jproject file including chronicles without local video paths. Keep inline content exactly or give the user the path or private download link.',
    { projectId },
    async (ctx, { projectId }, { read, write }) => {
      const { hasVideo, ...file } = await write.projects.export(ctx, projectId);
      return {
        structured: {
          projectId,
          ...(await read.deliver(ctx, {
            ...file,
            extension: 'jproject',
            mime: 'application/json',
            suffix: '',
            now: new Date(),
            advice: 'Export this project in ActoGraph.',
          })),
          ...(hasVideo && {
            note: 'Reattach videos after import. File paths are omitted.',
          }),
        },
      };
    },
  ),
  edit,
];
