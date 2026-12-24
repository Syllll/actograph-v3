import { DisplayModeEnum, isCategoryVisible, isStateEndObservable } from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import type { RowAnchor } from '../interaction/types';
import type { GraphRowExtent } from '../types/row-layout';
import { getBackgroundZoneForCategory } from '../utils/background-zone.utils';

/**
 * Ordonnée, en coordonnées monde, où dessiner ce qui vise une ligne :
 * - traits : ligne de l'observable, milieu de la catégorie sans observable ;
 * - frise : milieu du bandeau ;
 * - arrière-plan et trait vertical : haut de leur zone (tout le tracé, sauf si
 *   la catégorie vise un groupe ou une autre catégorie).
 *
 * `null` si la catégorie est inconnue, masquée ou sans ligne, ou si
 * l'observable demandé n'existe pas.
 */
export function computeRowAnchor(
  ctx: GraphContext,
  rows: readonly GraphRowExtent[],
  categoryId: string,
  observableName?: string | null,
): RowAnchor | null {
  const category = ctx.readingsPerCategory.find((entry) => entry.category.id === categoryId)?.category;
  if (!category || !isCategoryVisible(category)) return null;
  if (observableName && !category.children?.some(
    (child) => child.name === observableName && !isStateEndObservable(child),
  )) return null;

  const displayMode = ctx.getEffectiveDisplayMode(category);
  if (displayMode === DisplayModeEnum.Background || displayMode === DisplayModeEnum.VerticalLine) {
    const bounds = ctx.getAxisBounds();
    if (!bounds) return null;
    const zone = getBackgroundZoneForCategory(
      ctx,
      category,
      Math.min(bounds.topRight.y, bounds.bottomLeft.y),
      Math.max(bounds.topRight.y, bounds.bottomLeft.y),
    );
    return zone.height > 0
      ? { y: zone.topY, top: zone.topY, bottom: zone.topY + zone.height, displayMode }
      : null;
  }

  const row = rows.find((candidate) => candidate.categoryId === categoryId);
  if (!row) return null;
  const extent = { top: row.top, bottom: row.top + row.height, displayMode };
  if (displayMode === DisplayModeEnum.Frieze) {
    const frieze = ctx.getFriezeInfo(categoryId);
    return frieze ? { ...extent, y: frieze.centerY } : null;
  }
  if (!observableName) return { ...extent, y: (extent.top + extent.bottom) / 2 };
  const y = ctx.getYPos(categoryId, observableName);
  return y === -1 ? null : { ...extent, y };
}
