/**
 * Bornage horizontal de la géométrie des couches du monde quand une plage de
 * temps visible est active.
 *
 * Avec une plage étroite sur une chronique longue, les relevés hors plage ont
 * des abscisses très éloignées de l'axe (jusqu'à 10^7 px). Le masque de la
 * scène les cache, mais les dessiner coûte et dégrade la précision des
 * tracés. Les couches ignorent donc les segments entièrement hors plage et
 * tronquent aux bornes ceux qui la chevauchent.
 *
 * Sans plage (`bounds === null`), chaque fonction renvoie son entrée telle
 * quelle : la géométrie reste strictement identique à l'historique.
 */

/** Abscisses monde de la plage visible : axe Y → borne de fin de l'axe X. */
export interface VisibleXBounds {
  left: number;
  right: number;
}

/**
 * Segment horizontal [x1, x2] borné à la plage visible, ou `null` s'il est
 * entièrement en dehors. Sans plage, renvoie le segment inchangé.
 */
export function clipXSpan(
  x1: number,
  x2: number,
  bounds: VisibleXBounds | null,
): { x1: number; x2: number } | null {
  if (!bounds) return { x1, x2 };
  const start = Math.min(x1, x2);
  const end = Math.max(x1, x2);
  if (end < bounds.left || start > bounds.right) return null;
  const clippedStart = Math.max(start, bounds.left);
  const clippedEnd = Math.min(end, bounds.right);
  return x1 <= x2
    ? { x1: clippedStart, x2: clippedEnd }
    : { x1: clippedEnd, x2: clippedStart };
}

/** Vrai si l'abscisse est dans la plage visible (toujours vrai sans plage). */
export function isXVisible(x: number, bounds: VisibleXBounds | null): boolean {
  if (!bounds) return true;
  return x >= bounds.left && x <= bounds.right;
}

/**
 * Survol : vrai quand le pointeur est entre la borne de fin d'une plage
 * visible et la pointe de la flèche, zone qui correspondrait à un instant
 * postérieur à la plage. `timeEndX === null` (pas de plage) : toujours faux.
 */
export function isPastVisibleTimeEnd(x: number, timeEndX: number | null): boolean {
  return timeEndX !== null && Number.isFinite(timeEndX) && x > timeEndX;
}
