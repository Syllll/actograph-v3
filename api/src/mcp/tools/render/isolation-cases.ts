import type { IsolationCase } from '../../test/isolation-case';

export const RENDER_ISOLATION_CASES: Record<string, IsolationCase> = {
  render_graph: {
    calls: (bob) => [
      { id: bob.chronicleId },
      { id: bob.chronicleId, format: 'both', legend: true },
      { id: bob.chronicleId, from: '2026-12-01', to: '2026-12-02' },
    ],
    check: (result) => {
      expect(result.isError).toBe(true);
      expect(result.structuredContent.error.code).toBe('NOT_FOUND');
    },
  },
};
