/** Mesure de texte sans canvas : métriques lues dans les polices fournies par l'appelant. */
export interface MeasuredText {
  width: number;
  actualBoundingBoxLeft: number;
  actualBoundingBoxRight: number;
  actualBoundingBoxAscent: number;
  actualBoundingBoxDescent: number;
}

export interface FontMeasurer {
  measure(text: string, cssFont: string): MeasuredText;
}

/** Partie d'une police opentype.js utilisée ici ; ce paquet n'en dépend pas. */
export interface HeadlessFont {
  getAdvanceWidth(text: string, size: number): number;
  getPath(text: string, x: number, y: number, size: number): {
    getBoundingBox(): { x1: number; y1: number; x2: number; y2: number };
  };
}

export interface HeadlessFonts {
  regular: HeadlessFont;
  bold: HeadlessFont;
  italic: HeadlessFont;
}

const CACHE_LIMIT = 5000;
const EMPTY_BOX = { x1: 0, y1: 0, x2: 0, y2: 0 };

export function parseCssFont(font: string): { size: number; bold: boolean; italic: boolean } {
  return {
    size: Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 12),
    bold: /\b(bold|[6-9]00)\b/.test(font),
    italic: /\b(italic|oblique)\b/.test(font),
  };
}

export function createFontMeasurer(fonts: HeadlessFonts): FontMeasurer {
  const cache = new Map<string, MeasuredText>();
  return {
    measure(text, cssFont) {
      const key = `${cssFont}\n${text}`;
      const cached = cache.get(key);
      if (cached) return cached;
      const { size, bold, italic } = parseCssFont(cssFont);
      const font = bold ? fonts.bold : italic ? fonts.italic : fonts.regular;
      const box = text.trim() ? font.getPath(text, 0, 0, size).getBoundingBox() : EMPTY_BOX;
      const measured = {
        width: text ? font.getAdvanceWidth(text, size) : 0,
        // Chrome (Linux) arrondit la boîte des glyphes au pixel extérieur.
        actualBoundingBoxLeft: Math.ceil(-box.x1),
        actualBoundingBoxRight: Math.ceil(box.x2),
        actualBoundingBoxAscent: Math.ceil(-box.y1),
        actualBoundingBoxDescent: Math.ceil(box.y2),
      };
      if (cache.size >= CACHE_LIMIT) cache.clear();
      cache.set(key, measured);
      return measured;
    },
  };
}
