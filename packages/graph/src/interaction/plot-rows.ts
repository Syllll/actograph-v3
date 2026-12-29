import { DisplayModeEnum, isStateEndObservable } from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import type { GraphRowExtent } from '../types/row-layout';
import type { PlotRow } from './types';

/**
 * Catégories de l'axe Y et lignes de leurs observables, en coordonnées monde. La
 * limite entre deux lignes est à mi-chemin : ensemble, elles remplissent la catégorie.
 */
export function buildPlotRows(
  ctx: Pick<GraphContext, 'readingsPerCategory' | 'getYPos'>,
  extents: readonly GraphRowExtent[],
): PlotRow[] {
  return extents.flatMap(({ kind, categoryId, top, height, displayMode }): PlotRow[] => {
    if (kind !== 'category' || !categoryId) return [];
    const bottom = top + height;
    const category = ctx.readingsPerCategory.find((entry) => entry.category.id === categoryId)?.category;
    const lines = displayMode === DisplayModeEnum.Frieze ? [] : (category?.children ?? [])
      .filter((child) => !isStateEndObservable(child))
      .map(({ name }) => ({ observableName: name, y: ctx.getYPos(categoryId, name) }))
      .filter(({ y }) => y >= 0)
      .sort((a, b) => a.y - b.y);
    const limits = [top, ...lines.slice(1).map(({ y }, index) => (lines[index]!.y + y) / 2), bottom];
    return [{
      categoryId, top, bottom,
      lines: lines.map(({ observableName }, index) =>
        ({ observableName, top: limits[index]!, bottom: limits[index + 1]! })),
    }];
  });
}
