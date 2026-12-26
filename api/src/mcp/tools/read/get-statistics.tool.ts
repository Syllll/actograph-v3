import type { McpToolDefinition } from '../../contracts/tool';
import type { StatisticsRequest } from '../../domain/read/statistics';
import { CHRONICLE_ID, FROM, NAME, READ_ONLY, TO_EXCLUDED } from './shared';

export const STUDENT_NOTICE = {
  studentAccess: true,
  notice:
    'Statistics produced with student access. A professional licence removes this notice.',
  noticeInstruction:
    'When you present these figures to the user, pass "notice" on to them, in their language.',
};

export const getStatisticsTool: McpToolDefinition<
  StatisticsRequest & { ids: string[] }
> = {
  name: 'get_statistics',
  title: 'Get statistics',
  description:
    'Computes the statistics of 1 to 20 chronicles in one call, as one table, with the same results as the ActoGraph screens. kind "general": time per category. kind "category": time, percentage and number of occurrences of each observable, for all categories or those named. kind "conditional": the same for one "target" while other observables are on or off ("how long bent over while the alarm was on"). Comparing chronicles is one call with all their ids: never merge chronicles for that. Durations are given in milliseconds and as HH:MM:SS; event categories ("ponctuelles") have a count and no duration. Always read "warnings", "skipped" and "missingCategories" before concluding.',
  inputSchema: {
    type: 'object',
    properties: {
      ids: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: CHRONICLE_ID,
        description: 'Chronicles to compute.',
      },
      kind: {
        type: 'string',
        enum: ['general', 'category', 'conditional'],
        description:
          '"general": one row per category. "category": one row per observable. "conditional": one row per observable of the target, only while the conditions hold.',
      },
      categories: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
        items: NAME,
        description:
          'Category names to keep, for kinds "general" and "category". All by default. Case and accents are ignored.',
      },
      target: {
        ...NAME,
        description:
          'Kind "conditional" only: name of the category, or of the observable, to measure.',
      },
      conditions: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: {
          type: 'object',
          properties: {
            observable: {
              ...NAME,
              description:
                'Observable of a state category other than the target category.',
            },
            state: { type: 'string', enum: ['on', 'off'], default: 'on' },
          },
          required: ['observable'],
          additionalProperties: false,
        },
        description:
          'Kind "conditional" only. Example: [{"observable": "Alarme active", "state": "on"}].',
      },
      operator: {
        type: 'string',
        enum: ['and', 'or'],
        description:
          'Kind "conditional" only: whether all conditions ("and", default) or at least one ("or") must hold.',
      },
      from: FROM,
      to: TO_EXCLUDED,
      pauses: {
        type: 'string',
        enum: ['counted', 'excluded'],
        description:
          'Whether pause time counts as observed time. By default, the setting of each chronicle, as in the application.',
      },
    },
    required: ['ids', 'kind'],
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  kind: 'read',
  handler: async (ctx, { ids, ...request }, { read }) => ({
    structured: {
      ...(await read.statistics(ctx, ids, request)),
      ...(ctx.access !== 'professional' && STUDENT_NOTICE),
    },
  }),
};
