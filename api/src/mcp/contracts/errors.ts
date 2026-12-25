export interface McpToolErrorDetails {
  /** Rang (base 0) de la ligne fautive dans l'envoi de l'IA. */
  index?: number;
  /** Champ fautif, par exemple `readings[3].dateTime`. */
  field?: string;
  /** Valeurs valides proches de celle reçue. */
  suggestions?: string[];
  [key: string]: unknown;
}

/**
 * Erreur destinée à l'IA. `message` est en anglais, dit ce qui ne va pas et
 * quoi envoyer à la place. Il part tel quel : ni SQL, ni chemin, ni donnée
 * d'un autre compte.
 */
export class McpToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: McpToolErrorDetails,
  ) {
    super(message);
    this.name = 'McpToolError';
  }
}

export interface McpToolErrorResult {
  isError: true;
  content: { type: 'text'; text: string }[];
  structuredContent: Record<string, unknown>;
}

/**
 * Toute erreur inconnue devient un message générique : celle de TypeORM, par
 * exemple, porte la requête et ses paramètres.
 */
export function toToolErrorResult(
  error: unknown,
  source: string,
): McpToolErrorResult {
  const body =
    error instanceof McpToolError
      ? {
          code: error.code,
          message: error.message,
          ...(error.details && { details: error.details }),
        }
      : {
          code: 'INTERNAL_ERROR',
          message:
            'ActoGraph could not complete this call because of an internal error. Nothing in your arguments is known to be wrong. Retry once; if it fails again, tell the user.',
        };
  const structuredContent = { error: body, source };
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}
