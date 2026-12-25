/** Échanges avec le fil de rendu. Des types et une valeur, aucun import lourd. */
import type { IReading } from '@actograph/core';

/** Fichiers attendus à côté du fil, posés par `scripts/build-render.js`. */
export const RENDER_FILES = {
  worker: 'render-worker.js',
  wasm: 'resvg.wasm',
  regular: 'Arimo_400Regular.ttf',
  bold: 'Arimo_700Bold.ttf',
  italic: 'Arimo_400Regular_Italic.ttf',
} as const;

/** Ce que le moteur lit d'une chronique. */
export interface RenderChronicle {
  name: string;
  mode: 'calendar' | 'chronometer';
  meta: Record<string, unknown> | null;
  /** Texte JSON, tel qu'enregistré. */
  protocolItems: string;
  readings: Array<
    Pick<IReading, 'id' | 'type' | 'name' | 'dateTime' | 'sortOrder'>
  >;
}

export interface RenderJob {
  chronicle: RenderChronicle;
  /** Zone de dessin, en px. */
  width: number;
  height: number;
  legend: boolean;
  /** La mention « Accès étudiant » est dessinée dans l'image. */
  studentAccess: boolean;
  /** Absente : la plage enregistrée dans la chronique. */
  timeRange?: { start: Date; end: Date };
  png: boolean;
  /** Au-delà, l'image PNG est réduite sans changer la mise en page. */
  maxPixels: number;
  maxPngBytes: number;
}

export interface RenderResult {
  svg: string;
  width: number;
  height: number;
  /** Période dessinée, telle que le moteur l'a retenue. */
  period: { startMs: number; endMs: number } | null;
  png?: { data: Uint8Array; width: number; height: number };
}

/**
 * `load` : le fil n'a pas pu lire ses fichiers. `render` : cette chronique n'a
 * pas pu être dessinée. Le détail peut citer des données : il n'est pas transmis.
 */
export type RenderReply =
  | { ok: true; result: RenderResult }
  | { ok: false; stage: 'load' | 'render'; errorName: string };
