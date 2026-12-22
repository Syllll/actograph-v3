export interface AxisLabelLayoutItem {
  id: string;
  x: number;
  width: number;
  anchorX?: number;
  /**
   * Rang d'éclaircissage. Quand au moins un libellé en porte un, les rangs
   * élevés sont placés d'abord : les libellés gardés restent ancrés au
   * calendrier (minuit, janvier, années rondes) au lieu de dépendre du premier
   * libellé visible.
   */
  priority?: number;
}

/**
 * Sélectionne les labels dont la boîte horizontale ne chevauche aucun label
 * déjà retenu. Sans rang : parcours gauche → droite. Avec rangs : rang
 * décroissant, puis gauche → droite. Les ticks d'axe restent inchangés.
 */
export function selectNonOverlappingLabels(
  items: AxisLabelLayoutItem[],
  padding = 4,
): Set<string> {
  const kept = new Set<string>();
  const boxes = items.map((item) => {
    const left = item.x - item.width * (item.anchorX ?? 0);
    return { id: item.id, left, right: left + item.width, priority: item.priority };
  });

  if (!boxes.some((box) => box.priority !== undefined)) {
    let previousRightEdge = -Infinity;
    for (const box of boxes.sort((a, b) => a.left - b.left)) {
      if (box.left >= previousRightEdge + padding) {
        kept.add(box.id);
        previousRightEdge = box.right;
      }
    }
    return kept;
  }

  // Les libellés retenus restent triés par bord gauche : seuls les deux
  // voisins du candidat sont à comparer.
  const placed: Array<{ left: number; right: number }> = [];
  const ordered = boxes.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.left - b.left);
  for (const box of ordered) {
    let low = 0;
    let high = placed.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (placed[middle]!.left < box.left) low = middle + 1;
      else high = middle;
    }
    const before = placed[low - 1];
    const after = placed[low];
    if (before && box.left < before.right + padding) continue;
    if (after && after.left < box.right + padding) continue;
    placed.splice(low, 0, { left: box.left, right: box.right });
    kept.add(box.id);
  }
  return kept;
}

/** Bounds relative to a label's anchor, after rotation in screen pixels. */
export function rotatedLabelBounds(
  width: number, height: number, angleDeg: number, anchorX: number, anchorY = 0,
): { left: number; right: number; top: number; bottom: number } {
  const radians = angleDeg * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const corners = [
    [-width * anchorX, -height * anchorY],
    [width * (1 - anchorX), -height * anchorY],
    [-width * anchorX, height * (1 - anchorY)],
    [width * (1 - anchorX), height * (1 - anchorY)],
  ].map(([x, y]) => ({ x: x! * cos - y! * sin, y: x! * sin + y! * cos }));
  return {
    left: Math.min(...corners.map(p => p.x)), right: Math.max(...corners.map(p => p.x)),
    top: Math.min(...corners.map(p => p.y)), bottom: Math.max(...corners.map(p => p.y)),
  };
}

/** Evaluate all candidates before collision filtering so Auto cannot oscillate. */
export function resolveAutomaticLabelAngle(items: AxisLabelLayoutItem[], padding = 4): 0 | 45 {
  return selectNonOverlappingLabels(items, padding).size === items.length ? 0 : 45;
}
