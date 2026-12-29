/**
 * Hauteur des zones : elle se compte en lignes de l'axe Y, jamais en pixels, pour
 * suivre la taille, l'ordre et l'affichage des catégories. Module pur, sans Pixi.
 */
import type { CoveredRow } from '@actograph/core';
import type { PlotRow } from '../interaction/types';

/** Plus petite hauteur couverte : un observable, ou une catégorie sans lignes à elle (frise). */
interface Slot {
  row: number;
  observableName?: string;
  top: number;
  bottom: number;
}

/** Du premier au dernier emplacement couvert, compris. */
interface SlotRange {
  first: number;
  last: number;
}

export interface VerticalExtent {
  top: number;
  bottom: number;
}

const slotsOf = (rows: readonly PlotRow[]): Slot[] => rows.flatMap(({ lines, top, bottom }, row) =>
  (lines.length ? lines.map((line) => ({ row, ...line })) : [{ row, top, bottom }]));

/** De la plus haute à la plus basse des lignes couvertes qui sont affichées, `null` s'il n'y en a pas. */
function rangeOf(rows: readonly PlotRow[], slots: readonly Slot[], covered: readonly CoveredRow[]): SlotRange | null {
  const indexes = slots.flatMap((slot, index) => (covered.some(({ categoryId, observableName }) =>
    rows[slot.row]!.categoryId === categoryId
    // Une frise n'a pas de ligne par observable : son bandeau les vaut tous.
    && (!observableName || !slot.observableName || slot.observableName === observableName)) ? [index] : []));
  return indexes.length ? { first: indexes[0]!, last: indexes[indexes.length - 1]! } : null;
}

/** Lignes d'un intervalle : une catégorie couverte en entier est nommée sans ses observables. */
function coveredIn(rows: readonly PlotRow[], slots: readonly Slot[], { first, last }: SlotRange): CoveredRow[] {
  const inside = slots.slice(first, last + 1);
  return rows.flatMap(({ categoryId, lines }, row): CoveredRow[] => {
    const own = inside.filter((slot) => slot.row === row);
    if (own.length === Math.max(1, lines.length)) return [{ categoryId }];
    return own.map(({ observableName }) => ({ categoryId, observableName }));
  });
}

/** Lignes couvertes que le graphe ne montre pas (catégorie masquée) : gardées quand la hauteur change. */
const notShown = (rows: readonly PlotRow[], covered: readonly CoveredRow[]): CoveredRow[] =>
  covered.filter(({ categoryId }) => !rows.some((row) => row.categoryId === categoryId));

/** Indice de la valeur la plus proche. */
function nearest(values: readonly number[], wanted: number): number {
  return values.reduce((best, value, index) =>
    (Math.abs(value - wanted) < Math.abs(values[best]! - wanted) ? index : best), 0);
}

export const sameRows = (a: readonly CoveredRow[] | undefined, b: readonly CoveredRow[]): boolean =>
  a?.length === b.length && b.every((row) => a.some((other) =>
    other.categoryId === row.categoryId && other.observableName === row.observableName));

/** Étendue verticale des lignes couvertes, `null` si aucune n'est affichée. */
export function extentOfRows(rows: readonly PlotRow[], covered: readonly CoveredRow[]): VerticalExtent | null {
  const slots = slotsOf(rows);
  const range = rangeOf(rows, slots, covered);
  return range && { top: slots[range.first]!.top, bottom: slots[range.last]!.bottom };
}

/** Catégories entières rencontrées entre deux ordonnées. */
export function categoriesBetween(rows: readonly PlotRow[], from: number, to: number): CoveredRow[] {
  const top = Math.min(from, to);
  const bottom = Math.max(from, to);
  return rows.filter((row) => row.top <= bottom && row.bottom >= top).map(({ categoryId }) => ({ categoryId }));
}

/**
 * Lignes couvertes quand le bord `edge` est amené à l'ordonnée `y`, au plus près
 * d'une limite entre deux lignes. `extent` : hauteur actuelle, dont l'autre bord ne bouge pas.
 */
export function resizeRows(
  rows: readonly PlotRow[],
  covered: readonly CoveredRow[],
  extent: VerticalExtent,
  edge: 'top' | 'bottom',
  y: number,
): CoveredRow[] | null {
  const slots = slotsOf(rows);
  if (!slots.length) return null;
  const tops = slots.map(({ top }) => top);
  const bottoms = slots.map(({ bottom }) => bottom);
  const range = rangeOf(rows, slots, covered)
    ?? { first: nearest(tops, extent.top), last: nearest(bottoms, extent.bottom) };
  if (edge === 'top') range.first = Math.min(nearest(tops, y), range.last);
  else range.last = Math.max(nearest(bottoms, y), range.first);
  return [...coveredIn(rows, slots, range), ...notShown(rows, covered)];
}

/**
 * Lignes couvertes après un déplacement de `dy` pixels : autant de catégories si
 * elles sont couvertes en entier, sinon autant de lignes.
 */
export function moveRows(rows: readonly PlotRow[], covered: readonly CoveredRow[], dy: number): CoveredRow[] | null {
  const slots = slotsOf(rows);
  const range = rangeOf(rows, slots, covered);
  if (!range) return null;
  const wanted = slots[range.first]!.top + dy;
  const shifted = (steps: readonly VerticalExtent[], { first, last }: SlotRange): SlotRange => {
    const room = steps.length - (last - first);
    const next = nearest(steps.slice(0, room).map(({ top }) => top), wanted);
    return { first: next, last: next + last - first };
  };
  if (coveredIn(rows, slots, range).some(({ observableName }) => observableName)) {
    return coveredIn(rows, slots, shifted(slots, range));
  }
  const { first, last } = shifted(rows, { first: slots[range.first]!.row, last: slots[range.last]!.row });
  return rows.slice(first, last + 1).map(({ categoryId }) => ({ categoryId }));
}
