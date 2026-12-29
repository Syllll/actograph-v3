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

/** Emplacements de haut en bas, avec la place de chaque catégorie et de chaque observable. */
interface SlotIndex {
  slots: Slot[];
  categories: Map<string, SlotRange & { observables: Map<string, number> }>;
}

/** Gardé tant que les lignes affichées sont les mêmes : toutes les zones s'y placent à chaque image. */
const indexes = new WeakMap<readonly PlotRow[], SlotIndex>();

function indexOf(rows: readonly PlotRow[]): SlotIndex {
  let index = indexes.get(rows);
  if (!index) {
    index = { slots: [], categories: new Map() };
    for (const [row, { categoryId, lines, top, bottom }] of rows.entries()) {
      const first = index.slots.length;
      index.slots.push(...(lines.length ? lines.map((line) => ({ row, ...line })) : [{ row, top, bottom }]));
      index.categories.set(categoryId, {
        first, last: index.slots.length - 1,
        observables: new Map(lines.map(({ observableName }, line) => [observableName, first + line])),
      });
    }
    indexes.set(rows, index);
  }
  return index;
}

/** De la plus haute à la plus basse des lignes couvertes qui sont affichées, `null` s'il n'y en a pas. */
function rangeOf({ categories }: SlotIndex, covered: readonly CoveredRow[]): SlotRange | null {
  let range: SlotRange | null = null;
  for (const { categoryId, observableName } of covered) {
    const category = categories.get(categoryId);
    if (!category) continue;
    // Une frise n'a pas de ligne par observable : son bandeau les vaut tous.
    const line = observableName && category.observables.size ? category.observables.get(observableName) : null;
    if (line === undefined) continue;
    const [first, last] = line === null ? [category.first, category.last] : [line, line];
    range = range ? { first: Math.min(range.first, first), last: Math.max(range.last, last) } : { first, last };
  }
  return range;
}

/** Lignes d'un intervalle : une catégorie couverte en entier est nommée sans ses observables. */
function coveredIn(
  rows: readonly PlotRow[], { slots }: SlotIndex, { first, last }: SlotRange, before: readonly CoveredRow[],
): CoveredRow[] {
  const inside = slots.slice(first, last + 1);
  return rows.flatMap(({ categoryId, lines }, row): CoveredRow[] => {
    const own = inside.filter((slot) => slot.row === row);
    // En frise, les observables déjà choisis restent choisis : elle peut redevenir des lignes.
    const chosen = own.length && !lines.length ? before.filter((other) => other.categoryId === categoryId) : [];
    if (chosen.length) return chosen;
    if (own.length === Math.max(1, lines.length)) return [{ categoryId }];
    return own.map(({ observableName }) => ({ categoryId, observableName }));
  });
}

/** Lignes couvertes que le graphe ne montre pas (catégorie masquée) : gardées quand la hauteur change. */
const notShown = (rows: readonly PlotRow[], covered: readonly CoveredRow[]): CoveredRow[] =>
  covered.filter(({ categoryId }) => !rows.some((row) => row.categoryId === categoryId));

const isSameRange = (a: SlotRange, b: SlotRange): boolean => a.first === b.first && a.last === b.last;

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
  const index = indexOf(rows);
  const { slots } = index;
  const range = rangeOf(index, covered);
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
  const index = indexOf(rows);
  const { slots } = index;
  if (!slots.length) return null;
  const tops = slots.map(({ top }) => top);
  const bottoms = slots.map(({ bottom }) => bottom);
  const current = rangeOf(index, covered);
  const range = current
    ? { ...current } : { first: nearest(tops, extent.top), last: nearest(bottoms, extent.bottom) };
  if (edge === 'top') range.first = Math.min(nearest(tops, y), range.last);
  else range.last = Math.max(nearest(bottoms, y), range.first);
  if (current && isSameRange(current, range)) return [...covered];
  return [...coveredIn(rows, index, range, covered), ...notShown(rows, covered)];
}

/**
 * Lignes couvertes après un déplacement de `dy` pixels : autant de catégories si
 * elles sont couvertes en entier, sinon autant de lignes.
 */
export function moveRows(rows: readonly PlotRow[], covered: readonly CoveredRow[], dy: number): CoveredRow[] | null {
  const index = indexOf(rows);
  const { slots } = index;
  const range = rangeOf(index, covered);
  if (!range) return null;
  const wanted = slots[range.first]!.top + dy;
  const shifted = (steps: readonly VerticalExtent[], { first, last }: SlotRange): SlotRange => {
    const room = steps.length - (last - first);
    const next = nearest(steps.slice(0, room).map(({ top }) => top), wanted);
    return { first: next, last: next + last - first };
  };
  const byLine = coveredIn(rows, index, range, []).some(({ observableName }) => observableName);
  const from = byLine ? range : { first: slots[range.first]!.row, last: slots[range.last]!.row };
  const to = shifted(byLine ? slots : rows, from);
  // Déplacée dans le temps seulement : la zone garde ses lignes telles qu'elles ont été choisies.
  if (isSameRange(from, to)) return [...covered];
  const next = byLine
    ? coveredIn(rows, index, to, []) : rows.slice(to.first, to.last + 1).map(({ categoryId }) => ({ categoryId }));
  return [...next, ...notShown(rows, covered)];
}
