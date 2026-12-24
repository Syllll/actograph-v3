import { EXPORT_FORMATS } from '../../domain/read/export-document';
import type { IsolationCase } from '../../test/isolation-case';
import type { ToolResult } from '../../test/mcp-harness';

/** Une chronique d'un autre compte n'existe pas : ni « interdit », ni indice. */
const notFound = (result: ToolResult) => {
  expect(result.isError).toBe(true);
  expect(result.structuredContent.error.code).toBe('NOT_FOUND');
};

export const READ_ISOLATION_CASES: Record<string, IsolationCase> = {
  actograph_guide: {
    calls: () => [{}, { topic: 'recipes' }],
    check: (result) => expect(result.isError).toBeFalsy(),
  },
  get_chronicle: {
    calls: (bob) => [{ id: bob.chronicleId }],
    check: notFound,
  },
  get_readings: {
    calls: (bob) => [
      { id: bob.chronicleId },
      { id: bob.chronicleId, cursor: String(bob.readingId) },
      { id: bob.chronicleId, category: bob.itemId, format: 'csv' },
    ],
    check: notFound,
  },
  get_statistics: {
    calls: (bob) => [
      { ids: [bob.chronicleId], kind: 'general' },
      { ids: [bob.chronicleId], kind: 'category', categories: [bob.itemId] },
      {
        ids: [bob.chronicleId],
        kind: 'conditional',
        target: bob.itemId,
        conditions: [{ observable: bob.itemId }],
      },
    ],
    check: notFound,
  },
  export_chronicle: {
    calls: (bob) =>
      EXPORT_FORMATS.map((format) => ({ id: bob.chronicleId, format })),
    check: notFound,
  },
};
