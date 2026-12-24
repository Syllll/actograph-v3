import type { McpDb } from '../db/mcp-db';
import type { OwnedChronicles } from '../domain/owned-chronicles';
import type { ReadServices } from '../domain/read/read-services';
import type { WriteServices } from '../domain/write/write-services';
import type { McpContext } from './context';

/** Services du domaine offerts aux outils. Jamais un dépôt ni une entité. */
export interface McpToolDeps {
  db: McpDb;
  chronicles: OwnedChronicles;
  read: ReadServices;
  write: WriteServices;
}

export interface McpToolImage {
  /** Base64, sans préfixe `data:`. */
  data: string;
  mimeType: string;
}

export interface McpToolOutput {
  /** Le serveur y ajoute `source` et le répète en texte. */
  structured: Record<string, unknown>;
  images?: McpToolImage[];
  /** Textes ajoutés après le JSON. */
  texts?: string[];
}

/** Quatre indications, toutes obligatoires : une absence vaut « destructif ». */
export interface McpToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

/** Schéma JSON d'un objet fermé : un argument inconnu est refusé, pas ignoré. */
export interface McpInputSchema {
  type: 'object';
  properties: Record<string, Record<string, unknown>>;
  required?: string[];
  additionalProperties: false;
  [keyword: string]: unknown;
}

export interface McpToolDefinition<Input = any> {
  name: string;
  title: string;
  /** Anglais, avec le terme français d'ActoGraph entre parenthèses. */
  description: string;
  inputSchema: McpInputSchema;
  annotations: McpToolAnnotations;
  kind: 'read' | 'write';
  /** `input` a déjà été validé contre `inputSchema`. */
  handler(
    ctx: McpContext,
    input: Input,
    deps: McpToolDeps,
  ): Promise<McpToolOutput>;
}
