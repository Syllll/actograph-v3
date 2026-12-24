import { McpToolError } from '../../contracts/errors';

/**
 * Taille maximale d'une réponse d'outil. Un client refuse, ou coupe sans le
 * dire, un résultat de plus de 25 000 jetons.
 */
export const MAX_RESULT_BYTES = 60_000;

/** Place laissée aux champs qui entourent une liste ou un document. */
export const ENVELOPE_BYTES = 4_000;

/** Taille d'une valeur une fois écrite en JSON, échappements compris. */
export const jsonSize = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value) ?? '');

/** `advice` dit à l'IA quel filtre ajouter. */
export function tooLarge(advice: string): McpToolError {
  return new McpToolError(
    'TOO_LARGE',
    `The answer would be too large for one tool result (limit: about ${
      MAX_RESULT_BYTES / 1000
    } KB). ${advice}`,
  );
}

export function assertFits(
  structured: Record<string, unknown>,
  advice: string,
): Record<string, unknown> {
  if (jsonSize(structured) > MAX_RESULT_BYTES) throw tooLarge(advice);
  return structured;
}
