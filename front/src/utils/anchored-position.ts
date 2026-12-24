/**
 * Placement des panneaux et des menus ouverts près d'un point du graphe, et
 * largeur sous laquelle la fenêtre est trop étroite pour s'y ancrer.
 */

/** Sous cette largeur : menus et éditeurs en bas d'écran, boutons sans libellé, consigne courte. */
export const NARROW_WINDOW_PX = 600;

const MARGIN = 8;
const OFFSET = 12;

export interface ScreenPoint { x: number; y: number }
export interface ScreenSize { width: number; height: number }

const clamp = (value: number, max: number) => Math.round(Math.max(MARGIN, Math.min(value, max)));

/** Largeur d'un panneau, réduite à celle de la fenêtre. */
export const fittedWidth = (width: number, viewport: ScreenSize): number =>
  Math.min(width, viewport.width - 2 * MARGIN);

/** À droite du point, à gauche s'il n'y a pas la place ; toujours dans la fenêtre. */
function anchoredLeft(x: number, width: number, viewport: ScreenSize): number {
  const maxLeft = viewport.width - width - MARGIN;
  return clamp(x + OFFSET > maxLeft ? x - OFFSET - width : x + OFFSET, maxLeft);
}

/** Coin supérieur gauche d'un panneau de taille connue ; sans point, au tiers de la fenêtre. */
export function anchoredPosition(
  point: ScreenPoint | null,
  size: ScreenSize,
  viewport: ScreenSize,
): { left: number; top: number } {
  const maxTop = viewport.height - size.height - MARGIN;
  if (!point) {
    return {
      left: clamp((viewport.width - size.width) / 2, viewport.width - size.width - MARGIN),
      top: clamp(viewport.height / 3, maxTop),
    };
  }
  return {
    left: anchoredLeft(point.x, size.width, viewport),
    top: clamp(point.y + OFFSET > maxTop ? point.y - OFFSET - size.height : point.y + OFFSET, maxTop),
  };
}

/** Place d'un menu de hauteur inconnue : du côté du point où il reste le plus de place. */
export function anchoredMenuStyle(point: ScreenPoint, width: number, viewport: ScreenSize): Record<string, string> {
  const below = point.y <= viewport.height / 2;
  const room = (below ? viewport.height - point.y : point.y) - OFFSET - MARGIN;
  return {
    left: `${anchoredLeft(point.x, width, viewport)}px`,
    ...(below ? { top: `${point.y + OFFSET}px` } : { bottom: `${viewport.height - point.y + OFFSET}px` }),
    maxHeight: `${room}px`,
  };
}
