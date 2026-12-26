import { ensureContrastWithWhite, getGraphPalette } from '../utils/graph-palettes';

/** Colour of a discrete observable when nothing was chosen. */
export const PROJECT_POINT_COLOR = '#111827';
/** Smallest CIE76 distance accepted between two observables of one category. */
export const PROJECT_MIN_COLOR_DISTANCE = 20;

type Rgb = [number, number, number];
function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hex(c: Rgb) {
  return '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}
function lab(color: string): Rgb {
  const lin = rgb(color).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = lin;
  const xyz = [
    (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883,
  ].map((t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116));
  return [116 * xyz[1] - 16, 500 * (xyz[0] - xyz[1]), 200 * (xyz[1] - xyz[2])];
}
export function colorDistance(a: string, b: string) {
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
function nearest(color: string, taken: string[]) {
  return taken.reduce((m, t) => Math.min(m, colorDistance(color, t)), Infinity);
}
function mix(color: string, target: number, amount: number) {
  return hex(rgb(color).map((v) => v + (target - v) * amount) as Rgb);
}

/** Candidate colours of the n-th continuous category: each category continues
 * with its own tint of the palette, so two categories never share a colour. */
function pool(rank: number) {
  const bases = [...getGraphPalette('okabeIto').colors, ...getGraphPalette('tolBright').colors];
  const amount = Math.min(0.7, 0.35 + 0.15 * Math.floor(rank / 3));
  return bases.map((c) => {
    const base = ensureContrastWithWhite(c);
    if (rank % 3 === 1) return ensureContrastWithWhite(mix(base, 255, amount));
    if (rank % 3 === 2) return mix(base, 0, amount);
    return base;
  });
}

/** True when the colour is far enough from every colour already used. */
export function isDistinctColor(color: string, taken: string[]) {
  return nearest(color, taken) >= PROJECT_MIN_COLOR_DISTANCE;
}

/** The candidate farthest from all colours in `taken`. Tints of the palette
 * are only used when the palette itself has nothing distinct left. */
export function farthestColor(rank: number, taken: string[]) {
  const base = pool(rank);
  const groups = [base, base.map((c) => mix(c, 255, 0.25)), base.map((c) => mix(c, 0, 0.25))];
  let best = '';
  let score = -1;
  for (const group of groups) {
    for (const color of group) {
      const d = nearest(color, taken);
      if (d > score) {
        score = d;
        best = color;
      }
    }
    if (score >= PROJECT_MIN_COLOR_DISTANCE) break;
  }
  return best;
}
