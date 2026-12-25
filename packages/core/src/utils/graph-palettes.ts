/**
 * Palettes de couleurs du graphe.
 *
 * Fonctions pures et déterministes : mêmes entrées, mêmes couleurs. Toutes les
 * couleurs produites sont au format `#rrggbb`, distinctes dans une même cible
 * et assez contrastées avec le fond blanc du graphe
 * (`MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE`). L'observable réservé de fin d'état
 * n'est jamais coloré ni compté.
 */
import { isStateEndObservable } from './observation-graph-meta';
import { getEffectiveDisplayMode } from './graph-display-mode';
import { DisplayModeEnum } from '../enums';

export type GraphPaletteId = 'okabeIto' | 'tolBright' | 'vivid' | 'soft';

export interface GraphPalette {
  id: GraphPaletteId;
  /** Couleurs de base, dans l'ordre d'attribution. */
  colors: readonly string[];
  /** Palette conçue pour rester lisible avec les daltonismes courants. */
  colorblindSafe: boolean;
}

/**
 * Contraste minimal (rapport WCAG) d'une couleur de palette avec le blanc.
 *
 * Le seuil WCAG 1.4.11 (3:1) vise les contrôles d'interface ; il exclurait
 * toute palette douce et l'orange d'Okabe-Ito. Les marques du graphe sont de
 * grandes surfaces ou des traits épais, repérables à un contraste plus faible :
 * 2:1 écarte les couleurs quasi blanches et les jaunes pâles (le jaune
 * d'Okabe-Ito, 1,26:1, est assombri) tout en gardant des tons doux.
 */
export const MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE = 2;

export const GRAPH_PALETTES: readonly GraphPalette[] = [
  {
    // Okabe & Ito (2008), sans le noir, réservé aux observables par défaut.
    id: 'okabeIto',
    colors: ['#0072b2', '#e69f00', '#009e73', '#d55e00', '#cc79a7', '#56b4e9', '#f0e442'],
    colorblindSafe: true,
  },
  {
    // Paul Tol, « bright », sans le gris.
    id: 'tolBright',
    colors: ['#4477aa', '#ee6677', '#228833', '#ccbb44', '#66ccee', '#aa3377'],
    colorblindSafe: true,
  },
  {
    id: 'vivid',
    colors: ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#0fa3b1', '#f032e6', '#9a6324'],
    colorblindSafe: false,
  },
  {
    id: 'soft',
    colors: ['#7fa7d4', '#e89b7d', '#86c08f', '#c9a36b', '#b497d6', '#72bdbd', '#e08fae', '#a3b06a'],
    colorblindSafe: false,
  },
];

export const DEFAULT_GRAPH_PALETTE_ID: GraphPaletteId = 'okabeIto';

export function getGraphPalette(id: string | null | undefined): GraphPalette {
  return GRAPH_PALETTES.find((palette) => palette.id === id) ?? GRAPH_PALETTES[0];
}

// ---------------------------------------------------------------------------
// Conversions
// ---------------------------------------------------------------------------

interface Hsl {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

function parseHex(hex: string): [number, number, number] {
  const body = hex.trim().replace(/^#/, '');
  const full = body.length === 3 ? body.split('').map((c) => c + c).join('') : body.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    throw new Error(`Couleur invalide : ${hex}`);
  }
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('')}`;
}

function hexToHsl(hex: string): Hsl {
  const [r, g, b] = parseHex(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function hslToHex({ h, s, l }: Hsl): string {
  const hue = ((h % 360) + 360) % 360 / 360;
  const sat = clamp(s, 0, 1);
  const lig = clamp(l, 0, 1);
  if (sat === 0) return toHex(lig * 255, lig * 255, lig * 255);
  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  const channel = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return toHex(channel(hue + 1 / 3) * 255, channel(hue) * 255, channel(hue - 1 / 3) * 255);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Luminance relative WCAG 2.x d'une couleur `#rrggbb`. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Rapport de contraste WCAG d'une couleur avec le blanc (1 à 21). */
export function contrastWithWhite(hex: string): number {
  return 1.05 / (relativeLuminance(hex) + 0.05);
}

/**
 * Assombrit la couleur (même teinte, même saturation) jusqu'à atteindre le
 * contraste minimal avec le blanc. Une couleur déjà assez contrastée est
 * renvoyée normalisée, sans autre changement.
 */
export function ensureContrastWithWhite(
  hex: string,
  minContrast: number = MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE,
): string {
  const normalized = toHex(...parseHex(hex));
  if (contrastWithWhite(normalized) >= minContrast) return normalized;
  const hsl = hexToHsl(normalized);
  for (let l = hsl.l - 0.01; l > 0; l -= 0.01) {
    const candidate = hslToHex({ ...hsl, l });
    if (contrastWithWhite(candidate) >= minContrast) return candidate;
  }
  return '#000000';
}

/**
 * Rend chaque couleur unique dans la liste, en assombrissant puis en éclaircissant
 * par petits pas les doublons, sans jamais passer sous le contraste minimal.
 */
function makeDistinct(colors: string[], taken: Set<string> = new Set()): string[] {
  return colors.map((color) => {
    let candidate = color;
    const hsl = hexToHsl(color);
    for (let step = 1; taken.has(candidate) && step < 200; step += 1) {
      const delta = 0.015 * Math.ceil(step / 2) * (step % 2 === 1 ? -1 : 1);
      const shifted = hslToHex({ ...hsl, l: clamp(hsl.l + delta, 0.03, 0.97), h: hsl.h + (step > 60 ? step : 0) });
      if (contrastWithWhite(shifted) >= MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE) candidate = shifted;
    }
    taken.add(candidate);
    return candidate;
  });
}

/** Écart entre deux teintes, en degrés (0 à 180). */
function hueGap(a: number, b: number): number {
  const gap = Math.abs(a - b) % 360;
  return Math.min(gap, 360 - gap);
}

/**
 * `count` couleurs choisies parmi `candidates` pour écarter au plus leurs
 * teintes, entre elles et avec `reserved` (choix glouton du candidat le plus
 * éloigné). Au-delà des candidats, les couleurs restantes suivent l'ordre.
 */
function pickSpreadHues(candidates: string[], count: number, reserved: readonly string[]): string[] {
  const reservedHues = reserved.map((color) => hexToHsl(color).h);
  // Écart de chaque candidat avec la teinte retenue la plus proche, tenu à jour.
  const pool = candidates.map((color) => {
    const { h } = hexToHsl(color);
    return { color, h, gap: Math.min(360, ...reservedHues.map((reservedHue) => hueGap(h, reservedHue))) };
  });
  const chosen: string[] = [];
  while (chosen.length < count && pool.length > 0) {
    const best = pool.reduce((kept, candidate) => (candidate.gap > kept.gap ? candidate : kept));
    pool.splice(pool.indexOf(best), 1);
    chosen.push(best.color);
    for (const candidate of pool) candidate.gap = Math.min(candidate.gap, hueGap(candidate.h, best.h));
  }
  return chosen;
}

/** Variation de luminosité n° `round` (1, 2, …) d'une couleur de base. */
function lightnessVariant(hex: string, round: number): string {
  if (round === 0) return hex;
  const hsl = hexToHsl(hex);
  const magnitude = 0.13 * Math.ceil(round / 2);
  const delta = round % 2 === 1 ? -magnitude : magnitude;
  return ensureContrastWithWhite(hslToHex({ ...hsl, l: clamp(hsl.l + delta, 0.12, 0.85) }));
}

// ---------------------------------------------------------------------------
// Génération
// ---------------------------------------------------------------------------

/**
 * `count` couleurs distinctes : les couleurs de la palette dans l'ordre, puis,
 * au-delà de sa taille, des variations de luminosité (plus sombre, plus claire,
 * encore plus sombre…) des mêmes couleurs.
 */
export function colorsForObservables(palette: GraphPalette, count: number): string[] {
  const base = palette.colors.map((color) => ensureContrastWithWhite(color));
  const colors: string[] = [];
  for (let i = 0; i < Math.max(0, count); i += 1) {
    colors.push(lightnessVariant(base[i % base.length], Math.floor(i / base.length)));
  }
  return makeDistinct(colors);
}

/** Luminosité HSL la plus haute qui garde le contraste minimal pour cette teinte. */
function lightestAllowedLightness(hsl: Hsl): number {
  for (let l = 0.85; l > 0; l -= 0.01) {
    if (contrastWithWhite(hslToHex({ ...hsl, l })) >= MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE) return l;
  }
  return 0;
}

/**
 * Luminosité HSL de la nuance la plus foncée : plus bas, la teinte ne se
 * distingue plus du noir et toutes les palettes se ressemblent.
 */
const DARKEST_SHADE_LIGHTNESS = 0.3;

/** `count` nuances d'une même teinte, de la plus claire à la plus foncée. */
export function shadesOfColor(base: string, count: number): string[] {
  if (count <= 0) return [];
  const safeBase = ensureContrastWithWhite(base);
  if (count === 1) return [safeBase];
  const hsl = hexToHsl(safeBase);
  const tone = { ...hsl, s: Math.max(hsl.s, 0.35) };
  const lightest = lightestAllowedLightness(tone);
  const darkest = Math.min(DARKEST_SHADE_LIGHTNESS, lightest);
  const shades = Array.from({ length: count }, (_, i) =>
    ensureContrastWithWhite(hslToHex({ ...tone, l: lightest - ((lightest - darkest) * i) / (count - 1) })));
  return makeDistinct(shades);
}

/**
 * Une teinte par catégorie (couleurs de la palette, puis leurs variations),
 * des nuances de cette teinte pour ses observables. Toutes les couleurs
 * renvoyées sont distinctes entre elles.
 */
export function shadedColorsForCategories(palette: GraphPalette, observableCounts: readonly number[]): string[][] {
  const hues = colorsForObservables(palette, observableCounts.length);
  const taken = new Set<string>();
  return observableCounts.map((count, index) => makeDistinct(shadesOfColor(hues[index], count), taken));
}

// ---------------------------------------------------------------------------
// Application à un protocole
// ---------------------------------------------------------------------------

interface PaletteObservableLike {
  id: string;
  type?: string;
  meta?: Record<string, unknown> | null;
}

interface PaletteCategoryLike<TObservable extends PaletteObservableLike> {
  id: string;
  action?: string | null;
  graphPreferences?: { displayMode?: string | null; color?: string | null } | null;
  children?: readonly TObservable[] | null;
}

/**
 * Catégorie dont chaque observable reçoit une teinte nettement distincte
 * plutôt qu'une nuance d'une même teinte : en traits verticaux, ses événements
 * se croisent sur tout le graphe ; en arrière-plan, ses couleurs sont si
 * transparentes que des nuances se confondent.
 */
function wantsDistinctHues(category: PaletteCategoryLike<PaletteObservableLike>): boolean {
  const mode = getEffectiveDisplayMode(category as Parameters<typeof getEffectiveDisplayMode>[0]);
  return mode === DisplayModeEnum.VerticalLine || mode === DisplayModeEnum.Background;
}

/** Observables coloriables d'une catégorie : l'observable de fin est exclu. */
export function paletteObservablesOf<TObservable extends PaletteObservableLike>(
  category: PaletteCategoryLike<TObservable>,
): TObservable[] {
  return (category.children ?? []).filter(
    (child) => (child.type === undefined || child.type === 'observable') && !isStateEndObservable(child),
  );
}

export interface PaletteAssignment {
  observableId: string;
  categoryId: string;
  color: string;
}

/**
 * Vrai si une palette donne une teinte par catégorie, en nuances : quand
 * plusieurs catégories ont des observables à colorer. Seule, une catégorie
 * reçoit les couleurs de la palette, même quand la cible est tout le graphe.
 */
export function paletteUsesShades(categories: readonly PaletteCategoryLike<PaletteObservableLike>[]): boolean {
  return categories.filter((category) => paletteObservablesOf(category).length > 0).length > 1;
}

/**
 * Couleurs d'une palette pour des catégories : une seule catégorie reçoit des
 * couleurs distinctes de la palette ; plusieurs catégories (un groupe, tout le
 * graphe) reçoivent une teinte chacune, déclinée en nuances pour leurs observables
 * (sauf les traits verticaux et les arrière-plans, voir `wantsDistinctHues`).
 */
export function assignPaletteColors<TObservable extends PaletteObservableLike>(
  palette: GraphPalette,
  categories: readonly PaletteCategoryLike<TObservable>[],
  mode: 'distinct' | 'shades' = paletteUsesShades(categories) ? 'shades' : 'distinct',
): PaletteAssignment[] {
  const observablesByCategory = categories.map((category) => paletteObservablesOf(category));
  if (mode === 'distinct') {
    const flat = observablesByCategory.flatMap((observables, index) =>
      observables.map((observable) => ({ observable, categoryId: categories[index].id })));
    const colors = colorsForObservables(palette, flat.length);
    return flat.map(({ observable, categoryId }, index) => ({
      observableId: observable.id,
      categoryId,
      color: colors[index],
    }));
  }
  const distinct = categories.map((category) => wantsDistinctHues(category));
  let shades: string[][];
  if (!distinct.some(Boolean)) {
    shades = shadedColorsForCategories(palette, observablesByCategory.map((observables) => observables.length));
  } else {
    // Une teinte par catégorie en nuances, puis une teinte propre à chaque
    // observable des catégories en traits verticaux ou en arrière-plan,
    // toutes distinctes.
    const shadedCount = distinct.filter((value) => !value).length;
    const ownHues = observablesByCategory.reduce(
      (sum, observables, index) => sum + (distinct[index] ? observables.length : 0), 0);
    const shadedHues = colorsForObservables(palette, shadedCount);
    const eventHues = pickSpreadHues(
      colorsForObservables(palette, Math.max(palette.colors.length, shadedCount + ownHues) + shadedCount)
        .slice(shadedCount),
      ownHues,
      shadedHues,
    );
    const taken = new Set<string>();
    let nextShaded = 0;
    let nextOwn = 0;
    shades = observablesByCategory.map((observables, index) => {
      if (distinct[index]) {
        const own = eventHues.slice(nextOwn, nextOwn + observables.length);
        nextOwn += observables.length;
        return makeDistinct(own, taken);
      }
      return makeDistinct(shadesOfColor(shadedHues[nextShaded++], observables.length), taken);
    });
  }
  return observablesByCategory.flatMap((observables, index) =>
    observables.map((observable, rank) => ({
      observableId: observable.id,
      categoryId: categories[index].id,
      color: shades[index][rank],
    })));
}

// ---------------------------------------------------------------------------
// Couleur d'un nouvel élément
// ---------------------------------------------------------------------------

interface ColoredItemLike {
  type?: string;
  meta?: Record<string, unknown> | null;
  graphPreferences?: { color?: string | null } | null;
  children?: readonly ColoredItemLike[] | null;
}

/** Couleurs déjà posées dans un protocole (catégories et observables), en `#rrggbb`. */
export function collectProtocolColors(items: readonly ColoredItemLike[] | null | undefined): string[] {
  const colors: string[] = [];
  const visit = (item: ColoredItemLike) => {
    if (isStateEndObservable(item)) return;
    const color = item.graphPreferences?.color;
    if (typeof color === 'string' && color.trim()) {
      try {
        colors.push(toHex(...parseHex(color)));
      } catch {
        // Couleur nommée ou illisible : ignorée.
      }
    }
    for (const child of item.children ?? []) visit(child);
  };
  for (const item of items ?? []) visit(item);
  return colors;
}

/**
 * Première couleur de la palette (puis de ses variations) qui n'est pas déjà
 * utilisée. Ne modifie aucune couleur existante.
 */
export function nextDistinctPaletteColor(
  usedColors: Iterable<string>,
  palette: GraphPalette = getGraphPalette(DEFAULT_GRAPH_PALETTE_ID),
): string {
  const taken = new Set<string>();
  for (const color of usedColors) {
    try {
      taken.add(toHex(...parseHex(color)));
    } catch {
      // ignorée
    }
  }
  const size = palette.colors.length;
  for (let count = size; count <= size * 40; count += size) {
    const free = colorsForObservables(palette, count).find((color) => !taken.has(color));
    if (free) return free;
  }
  return colorsForObservables(palette, 1)[0];
}
