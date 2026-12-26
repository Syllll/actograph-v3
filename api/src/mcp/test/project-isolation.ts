import { enable } from '../tools/write/isolation-cases';
import { IsolationCase, SECRET } from './isolation-case';
import { McpHarness, TestUser, ToolResult } from './mcp-harness';

export async function seedProjects(h: McpHarness, id: number) {
  const create = async (user: TestUser, name: string, chronicleId: number) => {
    await enable(h, user);
    const { structuredContent: p } = await h.callTool(
      h.context(user),
      'edit_project',
      {
        action: 'create',
        name,
        operations: [{ add: ['desk-' + chronicleId] }],
      },
    );
    expect(p.status).toBe('done');
    return p;
  };
  const bob = await create('bob', SECRET, id);
  const alice = await create(
    'alice',
    'Alice',
    await h.addChronicle('alice', {
      name: 'Alice',
      items: [{ id: 'a', type: 'category', name: 'A', children: [] }],
    }),
  );
  return {
    projectId: bob.projectId,
    projectChange: bob.interventionId,
    revision: bob.revision,
    aliceProjectId: alice.projectId,
    aliceRevision: alice.revision,
  };
}
function refused(r: ToolResult) {
  expect(r.isError).toBe(true);
  expect(['NOT_FOUND', 'INVALID_INPUT']).toContain(
    r.structuredContent.error.code,
  );
}
const read: IsolationCase = {
  calls: ({ projectId }) => [{ projectId }],
  check: refused,
};
export const PROJECT_CASES: Record<string, IsolationCase> = {
  list_projects: {
    calls: (b) => [{}, { chronicleId: b.chronicleId }],
    check: (r) => {
      if (r.isError) return refused(r);
      expect(r.structuredContent.projects.map((p: any) => p.name)).toEqual([
        'Alice',
      ]);
    },
  },
  get_project: read,
  export_project: read,
  get_project_statistics: {
    calls: (b) => [
      { projectId: b.projectId },
      { projectId: b.aliceProjectId, category: 'cc1', second: b.chronicleId },
    ],
    check: refused,
  },
  edit_project: {
    calls: ({
      projectId,
      revision,
      chronicleId,
      aliceProjectId,
      aliceRevision,
    }) => [
      {
        action: 'edit',
        projectId,
        revision,
        operations: [{ name: 'Updated' }],
      },
      { action: 'delete', projectId, revision },
      { action: 'copy', projectId, revision, name: 'Copy' },
      { action: 'create', name: 'New', operations: [{ add: [chronicleId] }] },
      ...[
        { add: [chronicleId] },
        { remove: [chronicleId] },
        { assignments: [{ observationId: chronicleId, values: {} }] },
        { assignments: [{ observationId: 'desk-1', secondOf: chronicleId }] },
        { split: { key: 'cc1', observationIds: [chronicleId] } },
      ].map((op) => ({
        action: 'edit',
        projectId: aliceProjectId,
        revision: aliceRevision,
        operations: [{ name: 'Changed' }, op],
      })),
    ],
    check: refused,
  },
};
