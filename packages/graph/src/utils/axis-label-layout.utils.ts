export interface AxisLabelLayoutItem {
  id: string;
  x: number;
  width: number;
  anchorX?: number;
  /**
   * Rang d'éclaircissage. Quand au moins un libellé en porte un, c'est le
   * libellé de rang inférieur qui cède à chaque chevauchement : ceux qui
   * restent sont ancrés au calendrier (minuit, janvier, années rondes) au lieu
   * de dépendre du premier libellé visible.
   */
  priority?: number;
}

/**
 * Sélectionne les labels dont les boîtes horizontales ne se chevauchent pas.
 * Les ticks d'axe restent inchangés.
 *
 * Sans rang : parcours gauche → droite.
 *
 * Avec rangs : tant que deux voisins se chevauchent, celui de rang inférieur
 * est retiré ; à rang égal les deux le sont (ce rang ne tient pas ici), sauf
 * au rang le plus élevé, où celui de gauche reste. Sur des graduations
 * régulières, cela garde un libellé sur deux, puis sur quatre… aux mêmes
 * instants quelle que soit la plage, sans combler les trous par un libellé de
 * bord.
 */
export function selectNonOverlappingLabels(
  items: AxisLabelLayoutItem[],
  padding = 4,
): Set<string> {
  const boxes = items.map((item) => {
    const left = item.x - item.width * (item.anchorX ?? 0);
    return { id: item.id, left, right: left + item.width, priority: item.priority };
  }).sort((a, b) => a.left - b.left);

  if (!boxes.some((box) => box.priority !== undefined)) {
    const kept = new Set<string>();
    let previousRightEdge = -Infinity;
    for (const box of boxes) {
      if (box.left >= previousRightEdge + padding) {
        kept.add(box.id);
        previousRightEdge = box.right;
      }
    }
    return kept;
  }

  let active = boxes.map((box) => ({ ...box, rank: box.priority ?? 0 }));
  // Chaque passe retire au moins un libellé : au plus `boxes.length` passes.
  for (let pass = 0; pass <= boxes.length; pass++) {
    const topRank = active.reduce((max, box) => Math.max(max, box.rank), -Infinity);
    const dropped = new Set<string>();
    let previous: (typeof active)[number] | null = null;
    for (const current of active) {
      if (!previous || current.left >= previous.right + padding) {
        previous = current;
      } else if (previous.rank < current.rank) {
        dropped.add(previous.id);
        previous = current;
      } else if (current.rank < previous.rank || current.rank === topRank) {
        dropped.add(current.id);
      } else {
        dropped.add(previous.id);
        dropped.add(current.id);
        previous = null;
      }
    }
    if (dropped.size === 0) break;
    active = active.filter((box) => !dropped.has(box.id));
  }
  return new Set(active.map((box) => box.id));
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
