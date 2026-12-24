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
