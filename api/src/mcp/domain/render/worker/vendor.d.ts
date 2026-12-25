/** opentype.js 2 n'a pas de types : la seule fonction utilisée. */
declare module 'opentype.js' {
  export function parse(buffer: ArrayBuffer): {
    getAdvanceWidth(text: string, size: number): number;
    getPath(
      text: string,
      x: number,
      y: number,
      size: number,
    ): {
      getBoundingBox(): { x1: number; y1: number; x2: number; y2: number };
    };
  };
}

/**
 * `packages/graph/src/headless`, vu d'ici. Décrit à la main : ses vrais types
 * n'existent qu'une fois le paquet construit, et l'API doit se compiler sans.
 * `scripts/build-render.js` donne le fichier à ce nom.
 */
declare module '@actograph/graph-headless' {
  import type { parse } from 'opentype.js';

  type Font = ReturnType<typeof parse>;

  export function configureHeadlessGraph(config: {
    fonts: { regular: Font; bold: Font; italic: Font };
  }): void;

  export function renderChronicleToSvg(
    source: {
      mode?: string | null;
      meta?: Record<string, unknown> | null;
      protocol: { items: string };
      readings: object[];
    },
    options: {
      width?: number;
      height?: number;
      content?: 'graph' | 'legend' | 'combined';
      timeRange?: { start: Date; end: Date };
      legendWidth?: 'application' | 'text';
    },
  ): Promise<{
    svg: string;
    width: number;
    height: number;
    period: { startMs: number; endMs: number } | null;
    plot?: { x: number; y: number; width: number; height: number };
  }>;
}
