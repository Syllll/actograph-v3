/**
 * Plan d'application d'une palette de couleurs aux observables d'un protocole :
 * cible (catégorie, groupe, graphe entier), aperçu (couleur actuelle →
 * nouvelle) et écriture en série. Les couleurs viennent de `@actograph/core`.
 */
import {
  assignPaletteColors,
  DEFAULT_GRAPH_COLOR,
  getCategoryGroup,
  getGraphPalette,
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
 * est exclu). Une seule catégorie reçoit les couleurs de la palette ; un groupe
 * ou le graphe reçoit une teinte par catégorie, en nuances.
 */
export function buildPalettePreview(
  items: readonly PaletteItem[],
  paletteId: GraphPaletteId,
  target: PaletteTarget,
): PalettePreviewRow[] {
  const categories = categoriesForPaletteTarget(items, target);
  const mode = target.kind === 'category' ? 'distinct' : 'shades';
  const colorById = new Map(
    assignPaletteColors(getGraphPalette(paletteId), categories, mode)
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
      };
    }));
}

export interface PaletteWriteResult {
  applied: PalettePreviewRow[];
  failed: { row: PalettePreviewRow; error: unknown } | null;
  /** Lignes non tentées après l'échec. */
  skipped: PalettePreviewRow[];
}

/**
 * Écrit les nouvelles couleurs une à une, en attendant chaque réponse ; les
 * lignes inchangées ne sont pas écrites. S'arrête au premier échec et dit ce
 * qui a été appliqué.
 */
export async function writePaletteColors(
  rows: readonly PalettePreviewRow[],
  write: (observableId: string, color: string) => Promise<unknown>,
): Promise<PaletteWriteResult> {
  const toWrite = rows.filter((row) => row.changed);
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
