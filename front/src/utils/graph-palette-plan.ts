/**
 * Plan d'application d'une palette de couleurs aux observables d'un protocole :
 * cible (catégorie, groupe, graphe entier), aperçu (couleur actuelle →
 * nouvelle) et écriture en série. Les couleurs viennent de `@actograph/core`.
 */
import {
  assignPaletteColors,
  DEFAULT_GRAPH_PALETTE_ID,
  DEFAULT_GRAPH_COLOR,
  getCategoryGroup,
  getGraphPalette,
  GRAPH_PALETTES,
  normalizeGraphColor,
  paletteObservablesOf,
  type GraphPaletteId,
} from '@actograph/core';

export type PaletteTarget =
  | { kind: 'category'; categoryId: string }
  | { kind: 'group'; groupName: string }
  | { kind: 'graph' };

interface PaletteItem {
  id: string;
  name?: string;
  type?: string;
  meta?: Record<string, unknown> | null;
  graphPreferences?: { color?: string } | null;
  children?: PaletteItem[] | null;
}

export interface PalettePreviewRow {
  observableId: string;
  observableName: string;
  categoryId: string;
  categoryName: string;
  currentColor: string;
  newColor: string;
  changed: boolean;
  /** Sans couleur propre : il prend celle de sa catégorie, que la palette change aussi. */
  inherited: boolean;
}

/** Valeur stable d'une cible, pour un `q-select`. */
export function paletteTargetKey(target: PaletteTarget): string {
  if (target.kind === 'category') return `category:${target.categoryId}`;
  if (target.kind === 'group') return `group:${target.groupName}`;
  return 'graph';
}

export function parsePaletteTargetKey(key: string): PaletteTarget {
  if (key.startsWith('category:')) return { kind: 'category', categoryId: key.slice('category:'.length) };
  if (key.startsWith('group:')) return { kind: 'group', groupName: key.slice('group:'.length) };
  return { kind: 'graph' };
}

function categoriesOf(items: readonly PaletteItem[]): PaletteItem[] {
  return items.filter((item) => item.type === undefined || item.type === 'category');
}

/**
 * Catégories visées, dans l'ordre du protocole. « Tout le graphe » prend
 * toutes les catégories, masquées comprises : une catégorie réaffichée plus
 * tard garde une teinte cohérente avec les autres.
 */
export function categoriesForPaletteTarget(items: readonly PaletteItem[], target: PaletteTarget): PaletteItem[] {
  const categories = categoriesOf(items);
  if (target.kind === 'category') return categories.filter((category) => category.id === target.categoryId);
  if (target.kind === 'group') return categories.filter((category) => getCategoryGroup(category) === target.groupName);
  return categories;
}

/** Couleur affichée aujourd'hui : celle de l'observable, sinon celle héritée de sa catégorie. */
function currentColorOf(observable: PaletteItem, category: PaletteItem): string {
  const raw = observable.graphPreferences?.color || category.graphPreferences?.color || DEFAULT_GRAPH_COLOR;
  return normalizeGraphColor(raw, DEFAULT_GRAPH_COLOR).toLowerCase();
}

/**
 * Aperçu : une ligne par observable coloriable de la cible (l'observable de fin
 * est exclu). Une seule catégorie reçoit les couleurs de la palette ; plusieurs
 * reçoivent une teinte chacune, en nuances (règle : `paletteUsesShades`).
 */
export function buildPalettePreview(
  items: readonly PaletteItem[],
  paletteId: GraphPaletteId,
  target: PaletteTarget,
): PalettePreviewRow[] {
  const categories = categoriesForPaletteTarget(items, target);
  const colorById = new Map(
    assignPaletteColors(getGraphPalette(paletteId), categories)
      .map((assignment) => [assignment.observableId, assignment.color]),
  );
  return categories.flatMap((category) =>
    paletteObservablesOf(category).map((observable) => {
      const currentColor = currentColorOf(observable, category);
      const newColor = colorById.get(observable.id) ?? currentColor;
      return {
        observableId: observable.id,
        observableName: observable.name ?? '',
        categoryId: category.id,
        categoryName: category.name ?? '',
        currentColor,
        newColor,
        changed: newColor !== currentColor,
        inherited: !observable.graphPreferences?.color,
      };
    }));
}

/**
 * Palette qui correspond le mieux aux couleurs actuelles, pour ouvrir le
 * dialogue dessus : appliquée au graphe entier ou catégorie par catégorie, elle
 * doit expliquer au moins la moitié des couleurs. Sinon, la palette par défaut.
 */
export function detectCurrentPalette(items: readonly PaletteItem[]): GraphPaletteId {
  let best: GraphPaletteId = DEFAULT_GRAPH_PALETTE_ID;
  let bestRatio = 0;
  for (const { id } of GRAPH_PALETTES) {
    const rows = buildPalettePreview(items, id, { kind: 'graph' });
    if (rows.length === 0) break;
    const matching = new Set(rows.filter((row) => !row.changed).map((row) => row.observableId));
    for (const category of categoriesOf(items)) {
      buildPalettePreview(items, id, { kind: 'category', categoryId: category.id })
        .filter((row) => !row.changed)
        .forEach((row) => matching.add(row.observableId));
    }
    const ratio = matching.size / rows.length;
    if (ratio >= 0.5 && ratio > bestRatio) {
      best = id;
      bestRatio = ratio;
    }
  }
  return best;
}

/**
 * Couleur à donner aux catégories touchées, pour que leur pastille (tiroir,
 * protocole, tableau) suive la palette : celle de l'observable du milieu,
 * c'est-à-dire la nuance moyenne quand la catégorie est en nuances.
 */
export function categoryColorsFromRows(rows: readonly PalettePreviewRow[]): Map<string, string> {
  const byCategory = new Map<string, string[]>();
  for (const row of rows) {
    byCategory.set(row.categoryId, [...(byCategory.get(row.categoryId) ?? []), row.newColor]);
  }
  return new Map([...byCategory].map(([categoryId, colors]) =>
    [categoryId, colors[Math.floor((colors.length - 1) / 2)]]));
}

export interface PaletteWriteResult {
  applied: PalettePreviewRow[];
  failed: { row: PalettePreviewRow; error: unknown } | null;
  /** Lignes non tentées après l'échec. */
  skipped: PalettePreviewRow[];
}

/**
 * Écrit les nouvelles couleurs une à une, en attendant chaque réponse ; les
 * lignes inchangées ne sont pas écrites, sauf une couleur héritée : elle
 * suivrait la nouvelle couleur de la catégorie. S'arrête au premier échec et dit ce
 * qui a été appliqué.
 */
export async function writePaletteColors(
  rows: readonly PalettePreviewRow[],
  write: (observableId: string, color: string) => Promise<unknown>,
): Promise<PaletteWriteResult> {
  const toWrite = rows.filter((row) => row.changed || row.inherited);
  const applied: PalettePreviewRow[] = [];
  for (let index = 0; index < toWrite.length; index += 1) {
    const row = toWrite[index];
    try {
      await write(row.observableId, row.newColor);
      applied.push(row);
    } catch (error) {
      return { applied, failed: { row, error }, skipped: toWrite.slice(index + 1) };
    }
  }
  return { applied, failed: null, skipped: [] };
}
