/**
 * Zones de saisie à l'écran.
 *
 * Deux zones offertes ne se touchent jamais : des cibles trop rapprochées sont
 * toutes désactivées, à séparer par un zoom. Module pur, sans Pixi.
 */

/** Cible possible, en pixels écran. */
export interface GrabCandidate {
  id: string;
  x: number;
  y: number;
  /** Demi-hauteur de la cible quand elle dépasse le rayon (poignée d'une frise). */
  halfHeight?: number;
}

/**
 * Cibles trop rapprochées pour se saisir. La zone d'une cible est le rectangle
 * `x ± radius`, `y ± max(radius, halfHeight)` ; deux zones qui se touchent,
 * même par un bord, se désactivent l'une l'autre.
 */
export function findCrowdedTargets(candidates: readonly GrabCandidate[], radius: number): Set<string> {
  const crowded = new Set<string>();
  // Sur une même rangée (même ordonnée, même hauteur), une cible en conflit
  // avec une cible plus à gauche l'est aussi avec toutes celles qui les
  // séparent : la dernière cible de chaque rangée suffit.
  const lastOfRow = new Map<string, { candidate: GrabCandidate; half: number }>();
  for (const candidate of [...candidates].sort((a, b) => a.x - b.x)) {
    const half = Math.max(radius, candidate.halfHeight ?? 0);
    for (const { candidate: previous, half: previousHalf } of lastOfRow.values()) {
      if (candidate.x - previous.x <= 2 * radius
        && Math.abs(candidate.y - previous.y) <= half + previousHalf) {
        crowded.add(previous.id);
        crowded.add(candidate.id);
      }
    }
    lastOfRow.set(`${candidate.y}|${half}`, { candidate, half });
  }
  return crowded;
}
