import type { Door } from '../../contracts/context';

/** Zone de dessin : elle joue le rôle de la fenêtre dans l'application. */
export const DEFAULT_WIDTH = 1200;
export const DEFAULT_HEIGHT = 700;
export const MIN_SIDE = 300;
export const MAX_SIDE = 2400;

export interface RenderLimits {
  /** Plus grand côté de la zone de dessin, en px. */
  maxSide: number;
  /** Relevés de la chronique : le moteur les lit tous, quelle que soit la période. */
  maxReadings: number;
  /** Pixels du PNG, légende comprise ; au-delà il est réduit. */
  maxPixels: number;
  rendersPerMinute: number;
  /** Du lancement du fil à sa réponse. */
  timeoutMs: number;
  /** Mémoire JavaScript du fil. */
  maxHeapMb: number;
  /**
   * Mémoire que le processus peut prendre en plus pendant un rendu, wasm
   * compris. Mesuré : 340 Mo au plus aux plafonds ci-dessous.
   */
  maxGrowthMb: number;
}

/** Sur le web, un seul processus de 1 Go sert tout le monde. */
export const RENDER_LIMITS: Record<Door, RenderLimits> = {
  desktop: {
    maxSide: MAX_SIDE,
    maxReadings: 20_000,
    maxPixels: 5_000_000,
    rendersPerMinute: 20,
    timeoutMs: 20_000,
    maxHeapMb: 512,
    maxGrowthMb: 1000,
  },
  web: {
    maxSide: 1600,
    maxReadings: 5_000,
    maxPixels: 3_000_000,
    rendersPerMinute: 6,
    timeoutMs: 10_000,
    maxHeapMb: 256,
    maxGrowthMb: 500,
  },
};

/** Au-delà de 1 Mo une fois en base64, des clients refusent toute la réponse. */
export const MAX_PNG_BYTES = 650_000;

/** Rendus en attente derrière celui en cours, tous comptes confondus. */
export const MAX_WAITING = 2;

/** Rendus en cours ou en attente d'un même compte. */
export const MAX_PER_ACCOUNT = 2;
