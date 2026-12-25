import type { Door } from '../../contracts/context';
import type { ThreadLimits } from './thread';

/** Zone de dessin : elle joue le rôle de la fenêtre dans l'application. */
export const DEFAULT_WIDTH = 1200;
export const DEFAULT_HEIGHT = 700;
export const MIN_SIDE = 300;
export const MAX_SIDE = 2400;

export interface RenderLimits extends ThreadLimits {
  /** Plus grand côté de la zone de dessin, en px. */
  maxSide: number;
  /** Relevés de la chronique : le moteur les lit tous, quelle que soit la période. */
  maxReadings: number;
  /** Pixels du PNG, légende comprise ; au-delà il est réduit. */
  maxPixels: number;
  rendersPerMinute: number;
  /** Rendus en cours ou en attente d'un même compte. */
  perAccount: number;
}

/** Sur le web, un seul processus de 1 Go sert tout le monde. */
export const RENDER_LIMITS: Record<Door, RenderLimits> = {
  desktop: {
    maxSide: MAX_SIDE,
    maxReadings: 20_000,
    maxPixels: 5_000_000,
    rendersPerMinute: 20,
    // Un seul compte sur le bureau : il ne prend la place de personne.
    perAccount: 2,
    timeoutMs: 20_000,
    maxHeapMb: 512,
    // Mesuré, wasm compris : 340 Mo au plus aux plafonds ci-dessus.
    maxGrowthMb: 1000,
  },
  web: {
    maxSide: 1600,
    maxReadings: 5_000,
    maxPixels: 3_000_000,
    rendersPerMinute: 6,
    perAccount: 1,
    timeoutMs: 10_000,
    maxHeapMb: 256,
    maxGrowthMb: 500,
  },
};

/** Au-delà de 1 Mo une fois en base64, des clients refusent toute la réponse. */
export const MAX_PNG_BYTES = 650_000;

/** Rendus en attente derrière celui en cours, tous comptes confondus. */
export const MAX_WAITING = 2;
