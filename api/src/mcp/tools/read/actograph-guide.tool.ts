import type { McpToolDefinition } from '../../contracts/tool';
import { GUIDE_TOPICS, guideText, GuideTopic } from '../../domain/guide';
import { READ_ONLY } from './shared';

export const actographGuideTool: McpToolDefinition<{ topic?: GuideTopic }> = {
  name: 'actograph_guide',
  title: 'ActoGraph guide',
  description:
    'Explains how to work with ActoGraph: projects (chronicles seen together, compared or not), vocabulary (chronique, protocole, catégorie, observable, relevé), how to build a protocol with the user, how times and time zones work, step-by-step recipes (messy notes to a chronicle, adding readings, comparing chronicles, fixing mistakes), statistics, exports, undo and limits. Read the overview once before your first change or analysis, then the topic you need: "protocol" before creating a protocol, "recipes" before creating a chronicle.',
  inputSchema: {
    type: 'object',
    properties: {
      topic: {
        type: 'string',
        enum: [...GUIDE_TOPICS],
        default: 'overview',
        description: 'Part of the guide to read.',
      },
    },
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  kind: 'read',
  handler: async (_ctx, { topic = 'overview' }) => ({
    structured: { topic, topics: GUIDE_TOPICS, guide: guideText(topic) },
  }),
};
