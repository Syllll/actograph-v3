import type { McpHarness, ToolResult } from './mcp-harness';

/** Chaîne présente dans toutes les données de Bob : jamais dans une réponse à Alice. */
export const SECRET = 'BOB-SECRET';

/** Ce que la suite d'isolation a créé pour Bob. */
export interface BobFixture {
  /** Identifiant préfixé de sa chronique, tel que l'IA le verrait. */
  chronicleId: string;
  chronicleDbId: number;
  readingId: number;
  itemId: string;
  projectId: string;
  aliceProjectId: string;
  projectChange: string;
  revision: string;
  aliceRevision: string;
}

/**
 * Cas d'isolation d'un outil. Tous les envois partent avec le contexte
 * d'Alice et doivent viser, s'il en prend, chaque identifiant de Bob.
 */
export interface IsolationCase {
  /** Prépare ce dont le cas a besoin (intervention, ticket, fichier de Bob…). */
  setup?(
    h: McpHarness,
    bob: BobFixture,
  ): Promise<Record<string, unknown> | void>;
  calls(
    bob: BobFixture,
    extra: Record<string, unknown>,
  ): Array<Record<string, unknown>>;
  /** Contrôle propre à l'outil sur chaque réponse. */
  check(result: ToolResult): void;
}
