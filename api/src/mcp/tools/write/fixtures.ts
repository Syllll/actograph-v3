import type { McpContext } from '../../contracts/context';
import type { Era, McpHarness, ToolResult } from '../../test/mcp-harness';

/** Outils communs aux suites de `create_chronicle` et `add_readings`. */
export const POSTURE = {
  category: 'Posture',
  kind: 'state',
  observables: ['Debout', 'Marche', 'Assis'],
};
export const PLACE = {
  category: 'Lieu',
  kind: 'state',
  observables: ['Poste 3', { name: 'Magasin', description: 'Stock' }],
};
export const EVENTS = {
  category: 'Événements',
  kind: 'event',
  observables: ['Appel', 'Alarme'],
};
export const PROTOCOL = [POSTURE, PLACE, EVENTS];
/** Déclaration la plus courte : le protocole de ces suites est donné. */
export const GIVEN = { source: 'given_by_user' };
const NAMES = ['Debout', 'Poste 3', 'Appel', 'Marche', 'Magasin', 'Assis'];

const pad = (value: number) => String(value).padStart(2, '0');

/** `count` relevés espacés de `step` secondes à partir de `from`, heure locale. */
export const notes = (
  count: number,
  from = '2026-12-14T09:05:00',
  step = 60,
): Array<Record<string, string>> =>
  Array.from({ length: count }, (_, index) => {
    const at = new Date(Date.parse(`${from}Z`) + index * step * 1000);
    return {
      time: at.toISOString().slice(0, 19).replace('T', ' '),
      observable: NAMES[index % NAMES.length],
    };
  });

export const elapsed = (seconds: number) =>
  `${pad(Math.floor(seconds / 3600))}:${pad(
    Math.floor(seconds / 60) % 60,
  )}:${pad(seconds % 60)}`;

export const creation = (extra: Record<string, unknown> = {}) => ({
  name: 'Poste 3, 14/12',
  mode: 'calendar',
  timeZone: 'Europe/Paris',
  protocol: PROTOCOL,
  protocolBasis: GIVEN,
  readings: notes(60),
  ...extra,
});

/** Nombre de lignes de toutes les tables, sauf les réglages. */
export async function rowCounts(
  h: McpHarness,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const { tableName } of h.db.entityMetadatas) {
    const [row] = await h.db.query(`SELECT COUNT(*) AS n FROM "${tableName}"`);
    counts[tableName] = Number(row.n);
  }
  return counts;
}

export const caller =
  (h: McpHarness, ctx: () => McpContext) =>
  async (
    tool: string,
    args: Record<string, unknown>,
    options: { era?: Era; ctx?: McpContext } = {},
  ): Promise<any> => {
    const result: ToolResult = await h.callTool(
      options.ctx ?? ctx(),
      tool,
      args,
      { era: options.era },
    );
    if (!result.structuredContent) {
      throw new Error(`No structured answer: ${JSON.stringify(result)}`);
    }
    return result.structuredContent;
  };

/** Champ, code et rangs des défauts annoncés. */
export const problemsOf = (answer: any) => {
  expect(answer.error?.code).toBe('INVALID_INPUT');
  const { problems, problemCount } = answer.error.details;
  expect(problemCount).toBeGreaterThanOrEqual(problems.length);
  return problems as Array<{
    field: string;
    code: string;
    message: string;
    rows?: number[];
    suggestions?: string[];
  }>;
};
