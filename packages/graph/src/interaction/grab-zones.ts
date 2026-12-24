/**
 * Zones de saisie à l'écran et groupes denses.
 *
 * Deux zones offertes ne se touchent jamais : quand des cibles sont trop
 * rapprochées, aucune n'est offerte et elles forment un groupe dense, à
 * séparer par un zoom. Module pur, sans Pixi.
 */

/** Cible possible, en pixels écran. */
export interface GrabCandidate {
  id: string;
  x: number;
  y: number;
  /** Demi-hauteur de la cible quand elle dépasse le rayon (poignée d'une frise). */
  halfHeight?: number;
}

export interface DenseGroup {
  /** Cibles du groupe, de gauche à droite. */
  ids: string[];
  minX: number;
  maxX: number;
  /** Milieu vertical des cibles du groupe. */
  y: number;
}

export interface GrabZones {
  /** Cibles saisissables, dans l'ordre reçu. */
  offered: GrabCandidate[];
  /** Groupes de deux cibles ou plus, de gauche à droite. */
  denseGroups: DenseGroup[];
}

/**
 * Sépare les cibles saisissables des groupes denses. La zone d'une cible est
 * le rectangle `x ± radius`, `y ± max(radius, halfHeight)` ; deux zones qui se
 * touchent, même par un bord, sont en conflit, et les conflits se propagent de
 * proche en proche.
 */
export function resolveGrabZones(candidates: readonly GrabCandidate[], radius: number): GrabZones {
  const halfHeightOf = (candidate: GrabCandidate) => Math.max(radius, candidate.halfHeight ?? 0);
  const order = candidates.map((_, index) => index).sort((a, b) => candidates[a].x - candidates[b].x);

  const parent = candidates.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== root) [parent[index], index] = [root, parent[index]];
    return root;
  };

  // Sur une même rangée (même ordonnée, même hauteur), une cible en conflit
  // avec une cible plus à gauche l'est aussi avec toutes celles qui les
  // séparent : la dernière cible de chaque rangée suffit.
  const lastOfRow = new Map<string, number>();
  for (const index of order) {
    const candidate = candidates[index];
    const half = halfHeightOf(candidate);
    for (const other of lastOfRow.values()) {
      const previous = candidates[other];
      if (candidate.x - previous.x <= 2 * radius
        && Math.abs(candidate.y - previous.y) <= half + halfHeightOf(previous)) {
        parent[find(index)] = find(other);
      }
    }
    lastOfRow.set(`${candidate.y}|${half}`, index);
  }

  const members = new Map<number, GrabCandidate[]>();
  for (const index of order) {
    const root = find(index);
    const group = members.get(root);
    if (group) group.push(candidates[index]);
    else members.set(root, [candidates[index]]);
  }

  const offered = candidates.filter((_, index) => members.get(find(index))?.length === 1);
  const denseGroups: DenseGroup[] = [];
  for (const group of members.values()) {
    if (group.length < 2) continue;
    const ys = group.map((candidate) => candidate.y);
    denseGroups.push({
      ids: group.map((candidate) => candidate.id),
      minX: group[0].x,
      maxX: group[group.length - 1].x,
      y: (ys.reduce((a, b) => Math.min(a, b)) + ys.reduce((a, b) => Math.max(a, b))) / 2,
    });
  }
  return { offered, denseGroups };
}
