import type { BaseGraphic } from '../lib/base-graphic';
import { HALO_OVERHANG, type BackgroundContrast } from './background-contrast.utils';
import { safeEllipse } from './safe-graphics.utils';

/** Un relevé ponctuel, en coordonnées monde. */
export interface SeriesPoint {
  x: number;
  y: number;
  color: string;
  diameter: number;
}

/**
 * Points d'une catégorie d'événements, ronds à l'écran malgré l'étirement des
 * axes. Les liserés passent d'abord : aucun ne mord sur un point voisin.
 */
export function drawPoints(
  graphic: BaseGraphic,
  points: readonly SeriesPoint[],
  contrast: BackgroundContrast,
  stretch: { x: number; y: number },
): void {
  const draw = ({ x, y }: SeriesPoint, radius: number, color: string) =>
    safeEllipse(graphic, x, y, radius / stretch.x, radius / stretch.y, { fill: { color } });
  for (const point of points) {
    if (contrast.at(point.color, point.x, point.y)) {
      draw(point, point.diameter / 2 + HALO_OVERHANG, contrast.haloColor(point.color));
    }
  }
  for (const point of points) draw(point, point.diameter / 2, point.color);
}
