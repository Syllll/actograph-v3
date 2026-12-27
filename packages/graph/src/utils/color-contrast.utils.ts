/** Composantes d'une couleur, de 0 à 255. */
export type Rgb = readonly [number, number, number];

/** Couleur hexadécimale (3, 4, 6 ou 8 chiffres, transparence ignorée), `null` si elle est illisible. */
export function parseHexColor(color: string): Rgb | null {
  const hex = color.trim().replace(/^#/, '');
  const full = hex.length === 3 || hex.length === 4
    ? hex.slice(0, 3).split('').map((c) => c + c).join('')
    : hex.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  const channel = (offset: number) => parseInt(full.slice(offset, offset + 2), 16);
  return [channel(0), channel(2), channel(4)];
}

/** Couleur `over` posée sur `under` avec l'opacité donnée. */
export function blend(under: Rgb, over: Rgb, alpha: number): Rgb {
  const channel = (i: 0 | 1 | 2) => under[i] + (over[i] - under[i]) * alpha;
  return [channel(0), channel(1), channel(2)];
}

/** Luminance relative (WCAG). */
export function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((component) => {
    const value = component / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Rapport de contraste (WCAG) entre deux couleurs, de 1 à 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Noir ou blanc, le plus lisible sur la couleur donnée (noir si elle est illisible). */
export function contrastingInk(color: string): '#000000' | '#ffffff' {
  const rgb = parseHexColor(color);
  return rgb === null || relativeLuminance(rgb) > 0.179 ? '#000000' : '#ffffff';
}
