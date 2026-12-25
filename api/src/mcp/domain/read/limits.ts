import type { Door } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import type { ThreadLimits } from '../render/thread';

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

export interface ReadLimits extends ThreadLimits {
  /** Lignes d'une chronique exportée, marqueurs de séance compris. */
  maxExportRows: number;
  /** Total des chroniques d'un appel de `get_statistics`. */
  maxStatisticsRows: number;
}

/** Sur le web, un seul processus de 1 Go sert tout le monde. */
export const READ_LIMITS: Record<Door, ReadLimits> = {
  desktop: {
    maxExportRows: 100_000,
    maxStatisticsRows: 200_000,
    timeoutMs: 50_000,
    maxHeapMb: 1024,
    maxGrowthMb: 1500,
  },
  web: {
    maxExportRows: 20_000,
    maxStatisticsRows: 100_000,
    // Un seul calcul à la fois pour tous les comptes : le plus long attend peu.
    timeoutMs: 15_000,
    maxHeapMb: 256,
    maxGrowthMb: 400,
  },
};

/** Calculs en attente derrière le travail en cours : ils sont courts. */
export const MAX_WAITING_CALCULATIONS = 6;

/** Plusieurs statistiques demandées ensemble par une IA attendent leur tour. */
export const CALCULATIONS_PER_ACCOUNT = 3;

const CALCULATION_ERRORS = [
  'CALCULATION_TOO_HEAVY',
  'CALCULATION_UNAVAILABLE',
  'CALCULATION_BUSY',
];
/** Le fil a échoué, et non la chronique. */
export const isCalculationError = ({ code }: McpToolError): boolean =>
  CALCULATION_ERRORS.includes(code);
