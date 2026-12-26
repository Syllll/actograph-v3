/**
 * Étiquettes des états dans les frises (option `graphFriezeLabels`).
 *
 * Deux étapes pures, sans Pixi :
 * 1. `collectFriezeLabelCandidates` lit le contexte des couches et produit,
 *    pour chaque état dessiné d'une frise, son rectangle monde et son texte ;
 * 2. `layoutFriezeLabels` reçoit les rectangles projetés à l'écran et les
 *    largeurs de texte, et renvoie les positions : centrée dans le bandeau si
 *    le nom y tient, sinon (mode `auto`) déportée au-dessus ou au-dessous avec
 *    un trait de rappel, sans chevauchement entre étiquettes ni avec les dates
 *    de l'axe X ; sinon omise.
 *
 * Les traits verticaux (mode d'affichage « Trait vertical ») partagent ce
 * placement : leur étiquette se pose en haut du trait, à côté de lui
 * (`kind: 'verticalLine'`, voir `vertical-line.utils.ts`).
 */
import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  ProtocolItemActionEnum,
  isCategoryVisible,
  normalizeProtocolItemAction,
  resolveGraphColor,
  type GraphFriezeLabelMode,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import {
  getStateEndObservableName,
  iterContinuousDataPairs,
} from './continuous-segments.utils';
import { clipXSpan } from './visible-x-bounds.utils';

/** Nombre maximal d'étiquettes traitées par passe de placement. */
export const MAX_FRIEZE_LABELS = 2000;
/** Marge intérieure horizontale d'une étiquette dans son bandeau (px écran). */
export const FRIEZE_LABEL_PADDING = 4;
/** Écart entre le bandeau et une étiquette déportée (px écran). */
export const FRIEZE_LABEL_OFFSET = 4;
/** Écart minimal entre deux étiquettes sur une même ligne (px écran). */
export const FRIEZE_LABEL_GAP = 4;
/** Couleur du texte et du trait de rappel des étiquettes déportées. */
export const FRIEZE_LABEL_OUTSIDE_COLOR = '#333333';

/** Nature d'une étiquette : état de frise (défaut) ou trait vertical. */
export type FriezeLabelKind = 'state' | 'verticalLine';

/** Écart horizontal entre un trait vertical et son étiquette (px écran) : la poignée d'Ajuster tient dedans. */
export const VERTICAL_LINE_LABEL_OFFSET = 8;
/** Nombre de rangées essayées sous le haut d'un trait avant d'omettre l'étiquette. */
export const VERTICAL_LINE_LABEL_ROWS = 4;

/**
 * État d'une frise (ou trait vertical, `x1 === x2`), en coordonnées monde
 * (repère du plot).
 */
export interface FriezeLabelCandidate {
  id: string;
  categoryId: string;
  text: string;
  x1: number;
  x2: number;
  /** Haut et bas du bandeau (monde). */
  top: number;
  bottom: number;
  /** Couleur de fond derrière le texte centré (blanc pour un motif). */
  background: string;
  /** Absent : état de frise. */
  kind?: FriezeLabelKind;
}

type CandidateContext = Pick<
  GraphContext,
  | 'readingsPerCategory'
  | 'getDateTimePos'
  | 'getVisibleXBounds'
  | 'getFriezeInfo'
  | 'getObservablePreferences'
  | 'getEffectiveDisplayMode'
>;

/**
 * États des frises continues visibles, dans l'ordre du protocole puis du
 * temps. Un observable dont la préférence `showLabel` vaut `false` (propre ou
 * héritée de sa catégorie) n'a pas d'étiquette.
 */
export function collectFriezeLabelCandidates(ctx: CandidateContext): FriezeLabelCandidate[] {
  const candidates: FriezeLabelCandidate[] = [];
  const visibleX = ctx.getVisibleXBounds();

  for (const { category, readings } of ctx.readingsPerCategory) {
    if (!isCategoryVisible(category)) continue;
    if (ctx.getEffectiveDisplayMode(category) !== DisplayModeEnum.Frieze) continue;
    if (normalizeProtocolItemAction(category.action) === ProtocolItemActionEnum.Discrete) continue;
    const frieze = ctx.getFriezeInfo(category.id);
    if (!frieze) continue;
    const top = Math.min(frieze.startY, frieze.endY);
    const bottom = Math.max(frieze.startY, frieze.endY);
    const endObservableName = getStateEndObservableName(category);

    let index = 0;
    for (const { from, to } of iterContinuousDataPairs(readings, { endObservableName })) {
      index += 1;
      const text = from.name ?? '';
      if (!text) continue;
      const prefs = ctx.getObservablePreferences(category, text);
      if (prefs?.showLabel === false) continue;
      const rawX1 = ctx.getDateTimePos(from.dateTime);
      const rawX2 = ctx.getDateTimePos(to.dateTime);
      if (!Number.isFinite(rawX1) || !Number.isFinite(rawX2) || rawX2 - rawX1 <= 0) continue;
      const span = clipXSpan(rawX1, rawX2, visibleX);
      if (!span || span.x2 - span.x1 <= 0) continue;
      const pattern = prefs?.backgroundPattern ??
        category.graphPreferences?.backgroundPattern ??
        BackgroundPatternEnum.Solid;
      candidates.push({
        id: `${category.id}:${index}`,
        categoryId: category.id,
        text,
        x1: span.x1,
        x2: span.x2,
        top,
        bottom,
        background: pattern === BackgroundPatternEnum.Solid ? resolveGraphColor(prefs) : '#ffffff',
      });
    }
  }
  return candidates;
}

/** Rectangle écran d'un état, avec la largeur mesurée de son texte. */
export interface FriezeLabelBox {
  id: string;
  text: string;
  textWidth: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  background: string;
  /** Absent : état de frise. */
  kind?: FriezeLabelKind;
}

export interface FriezeLabelPlacement {
  id: string;
  text: string;
  /** Centre du texte (px écran). */
  x: number;
  y: number;
  fill: string;
  /** `line` : étiquette d'un trait vertical, en haut du trait. */
  placement: 'inside' | 'above' | 'below' | 'line';
  /** Trait de rappel d'une étiquette déportée. */
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

export interface FriezeLabelLayoutOptions {
  mode: Exclude<GraphFriezeLabelMode, 'off'>;
  fontSize: number;
  /** Bord gauche du tracé (axe Y) : rien ne déborde à gauche. */
  minX: number;
  /** Bord droit utile (fin de la plage visible ou du canvas). */
  maxX: number;
  /** Bornes verticales de l'écran : les bandeaux hors écran sont ignorés. */
  minY?: number;
  maxY?: number;
  /** Ligne de l'axe X : aucune étiquette ne descend dessous, sur les dates. */
  axisY?: number;
  maxLabels?: number;
}

/** Texte noir ou blanc selon la luminance relative (WCAG) du fond. */
export function contrastTextColor(background: string): '#000000' | '#ffffff' {
  const hex = background.trim().replace(/^#/, '');
  const full = hex.length === 3 || hex.length === 4
    ? hex.slice(0, 3).split('').map((c) => c + c).join('')
    : hex.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) return '#000000';
  const channel = (offset: number) => {
    const value = parseInt(full.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return luminance > 0.179 ? '#000000' : '#ffffff';
}

interface PlacedRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  center: number;
}

/**
 * Index des rectangles déjà placés, par tranche verticale de la hauteur d'une
 * ligne de texte, triés par centre : seuls les rectangles dont le centre est
 * à moins d'une demi-largeur maximale du candidat sont examinés.
 */
class PlacedIndex {
  private readonly buckets = new Map<number, PlacedRect[]>();
  private maxHalfWidth = 0;

  constructor(private readonly bucketHeight: number) {}

  private keys(top: number, bottom: number): number[] {
    const first = Math.floor(top / this.bucketHeight);
    const last = Math.floor(bottom / this.bucketHeight);
    const keys: number[] = [];
    for (let key = first; key <= last; key += 1) keys.push(key);
    return keys;
  }

  collides(rect: Omit<PlacedRect, 'center'>, gap: number): boolean {
    for (const key of this.keys(rect.top, rect.bottom)) {
      const list = this.buckets.get(key);
      if (!list) continue;
      // Premier rectangle dont le centre est trop à droite pour gêner.
      const limit = rect.right + this.maxHalfWidth + gap;
      let low = 0;
      let high = list.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (list[middle]!.center <= limit) low = middle + 1;
        else high = middle;
      }
      for (let i = low - 1; i >= 0; i -= 1) {
        const other = list[i]!;
        if (other.center + this.maxHalfWidth + gap < rect.left) break;
        if (other.right + gap > rect.left && other.left - gap < rect.right &&
            other.bottom > rect.top && other.top < rect.bottom) {
          return true;
        }
      }
    }
    return false;
  }

  add(rect: Omit<PlacedRect, 'center'>): void {
    const placed = { ...rect, center: (rect.left + rect.right) / 2 };
    this.maxHalfWidth = Math.max(this.maxHalfWidth, (rect.right - rect.left) / 2);
    for (const key of this.keys(rect.top, rect.bottom)) {
      const list = this.buckets.get(key);
      if (!list) {
        this.buckets.set(key, [placed]);
        continue;
      }
      // Insertion triée par centre (recherche dichotomique).
      let low = 0;
      let high = list.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (list[middle]!.center <= placed.center) low = middle + 1;
        else high = middle;
      }
      list.splice(low, 0, placed);
    }
  }
}

/**
 * Placement des étiquettes, en px écran. Pur et déterministe : mêmes entrées,
 * mêmes positions. Coût linéaire en nombre d'états visibles (plafonné à
 * `maxLabels`), plus un tri.
 */
export function layoutFriezeLabels(
  boxes: readonly FriezeLabelBox[],
  options: FriezeLabelLayoutOptions,
): FriezeLabelPlacement[] {
  const { fontSize, minX, maxX, mode } = options;
  if (!(maxX > minX) || !(fontSize > 0)) return [];
  const minY = options.minY ?? -Infinity;
  const maxY = options.maxY ?? Infinity;
  const axisY = options.axisY ?? Infinity;
  const maxLabels = options.maxLabels ?? MAX_FRIEZE_LABELS;
  const textHeight = fontSize * 1.2;

  const visible: Array<FriezeLabelBox & { clipLeft: number; clipRight: number; mid: number }> = [];
  const lines: FriezeLabelBox[] = [];
  for (const box of boxes) {
    if (box.kind === 'verticalLine') {
      if (box.left < minX || box.left > maxX) continue;
      if (box.bottom < minY || box.top > maxY) continue;
      lines.push(box);
      continue;
    }
    const clipLeft = Math.max(box.left, minX);
    const clipRight = Math.min(box.right, maxX);
    if (clipRight - clipLeft <= 0) continue;
    if (box.bottom < minY || box.top > maxY) continue;
    visible.push({ ...box, clipLeft, clipRight, mid: (clipLeft + clipRight) / 2 });
  }
  // Au-delà du plafond, les bandeaux les plus larges gardent leur nom, quelle
  // que soit leur catégorie.
  if (lines.length > maxLabels) lines.length = maxLabels;
  const room = maxLabels - lines.length;
  if (visible.length > room) {
    visible.sort((a, b) => (b.clipRight - b.clipLeft) - (a.clipRight - a.clipLeft));
    visible.length = room;
  }
  visible.sort((a, b) => a.mid - b.mid || a.top - b.top);

  const placements: FriezeLabelPlacement[] = [];
  const outside: typeof visible = [];
  const index = new PlacedIndex(Math.max(1, textHeight));

  // Étiquettes centrées d'abord : elles réservent leur place, les déportées
  // les contournent.
  for (const box of visible) {
    const fitsWidth = box.textWidth + 2 * FRIEZE_LABEL_PADDING <= box.clipRight - box.clipLeft;
    const fitsHeight = textHeight <= box.bottom - box.top;
    if (fitsWidth && fitsHeight) {
      const y = (box.top + box.bottom) / 2;
      placements.push({
        id: box.id, text: box.text, x: box.mid, y,
        fill: contrastTextColor(box.background), placement: 'inside', leader: null,
      });
      index.add({
        left: box.mid - box.textWidth / 2, right: box.mid + box.textWidth / 2,
        top: y - textHeight / 2, bottom: y + textHeight / 2,
      });
    } else if (mode === 'auto') {
      outside.push(box);
    }
  }

  // Traits verticaux : en haut du trait, à droite (à gauche contre le bord
  // droit), en descendant d'une rangée en cas de chevauchement.
  lines.sort((a, b) => a.left - b.left || a.top - b.top);
  for (const box of lines) {
    const halfWidth = box.textWidth / 2;
    const right = box.left + VERTICAL_LINE_LABEL_OFFSET + box.textWidth;
    const left = box.left - VERTICAL_LINE_LABEL_OFFSET - box.textWidth;
    let x: number;
    if (right <= maxX) x = box.left + VERTICAL_LINE_LABEL_OFFSET + halfWidth;
    else if (left >= minX) x = box.left - VERTICAL_LINE_LABEL_OFFSET - halfWidth;
    else continue;
    const firstTop = Math.max(box.top, minY) + FRIEZE_LABEL_OFFSET;
    for (let row = 0; row < VERTICAL_LINE_LABEL_ROWS; row += 1) {
      const top = firstTop + row * (textHeight + FRIEZE_LABEL_GAP);
      if (top + textHeight > box.bottom) break;
      const rect = { left: x - halfWidth, right: x + halfWidth, top, bottom: top + textHeight };
      if (index.collides(rect, FRIEZE_LABEL_GAP)) continue;
      index.add(rect);
      placements.push({
        id: box.id, text: box.text, x, y: top + textHeight / 2,
        fill: FRIEZE_LABEL_OUTSIDE_COLOR, placement: 'line', leader: null,
      });
      break;
    }
  }

  for (const box of outside) {
    const halfWidth = box.textWidth / 2;
    if (box.textWidth > maxX - minX) continue;
    const x = Math.min(maxX - halfWidth, Math.max(minX + halfWidth, box.mid));
    const sides: Array<{ placement: 'above' | 'below'; y: number; edge: number }> = [
      { placement: 'above', y: box.top - FRIEZE_LABEL_OFFSET - textHeight / 2, edge: box.top },
      { placement: 'below', y: box.bottom + FRIEZE_LABEL_OFFSET + textHeight / 2, edge: box.bottom },
    ];
    for (const side of sides) {
      const rect = {
        left: x - halfWidth, right: x + halfWidth,
        top: side.y - textHeight / 2, bottom: side.y + textHeight / 2,
      };
      if (rect.bottom > axisY) continue;
      if (index.collides(rect, FRIEZE_LABEL_GAP)) continue;
      index.add(rect);
      const labelEdge = side.placement === 'above' ? rect.bottom : rect.top;
      placements.push({
        id: box.id, text: box.text, x, y: side.y,
        fill: FRIEZE_LABEL_OUTSIDE_COLOR, placement: side.placement,
        leader: { x1: box.mid, y1: side.edge, x2: x, y2: labelEdge },
      });
      break;
    }
  }

  return placements;
}
