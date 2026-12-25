import type { McpDb } from '../db/mcp-db';
import type { OwnedChronicles } from '../domain/owned-chronicles';
import type { ReadServices } from '../domain/read/read-services';
import type { RenderServices } from '../domain/render/render-services';
import type { WriteServices } from '../domain/write/write-services';
import type { McpContext } from './context';

/** Services du domaine offerts aux outils. Jamais un dépôt ni une entité. */
export interface McpToolDeps {
  db: McpDb;
  chronicles: OwnedChronicles;
  read: ReadServices;
  render: RenderServices;
  write: WriteServices;
}

/**
 * Contexte d'un appel d'outil : celui de la porte, plus l'accord que
 * l'utilisateur vient de donner sur une carte affichée par son client.
 */
export interface McpCallContext extends McpContext {
  confirmation?: { ticket: string };
}

/**
 * Lancée par le domaine (`Confirmations.guard`) quand une action critique
 * attend un accord. Le serveur la change en carte, puis rappelle l'outil avec
 * `ctx.confirmation` ; sans carte possible, il rend `sayToUser` et le ticket à
 * l'IA. Un outil la laisse passer.
 */
export class ConfirmationRequired extends Error {
  constructor(
    readonly ticket: string,
    /** Phrase complète, noms déjà nettoyés. */
    readonly sayToUser: string,
  ) {
    super('Confirmation required');
    this.name = 'ConfirmationRequired';
  }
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
    ctx: McpCallContext,
    input: Input,
    deps: McpToolDeps,
  ): Promise<McpToolOutput>;
}
