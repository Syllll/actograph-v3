/**
 * Place prise par les annotations sous un tracé, estimée avant tout dessin :
 * un hôte qui empile des chroniques en a besoin pour les espacer.
 */
import type { ResolvedAnnotation } from '@actograph/core';
import type { YAxis } from '../pixi-app/axis/y-axis';
import { normalizeAxisFontSize } from '../types/graph-render-options';
import { createAnnotationTexts } from './AnnotationOverlay';
import { layoutAnnotations, type AnnotationLayout, type LayoutEnvironment } from './annotation-layout';

/** L'échelle de temps n'est pas encore connue : une durée est supposée large comme son texte écrit à côté. */
const SPAN_PX = 170;
const FRAME_WIDTH_PX = 900;

const bottomOf = (layout: AnnotationLayout): number => {
  if (layout.kind === 'note') return layout.bubble?.bottom ?? 0;
  // Une zone reste dans le tracé, pas toujours le texte écrit à côté ou dessous.
  if (layout.kind === 'zone') return layout.textRect?.bottom ?? 0;
  return Math.max(layout.rect.bottom, layout.textRect?.bottom ?? 0);
};

/** Ordonnée à l'écran du bas des bulles et des flèches, 0 s'il n'y en a pas. `stretchY` : étirement vertical. */
export function annotationsBottom(
  items: readonly ResolvedAnnotation[],
  axis: YAxis,
  stretchY: number,
  fontSize: number | undefined,
): number {
  if (!items.length) return 0;
  // Donne leur position aux lignes.
  axis.draw();
  const top = axis.getAxisEnd()!.y * stretchY;
  const bottom = axis.getAxisStart()!.y * stretchY;
  const rows = axis.getRowExtents();
  const getRowAnchor: LayoutEnvironment['getRowAnchor'] = (categoryId, observableName) => {
    const row = rows.find((candidate) => candidate.categoryId === categoryId);
    // Sans ligne à elle (arrière-plan, trait vertical) : le haut du tracé.
    if (!row) return { y: top, top, bottom };
    const y = axis.getFriezeInfo(categoryId)?.centerY
      ?? (observableName ? axis.getPosFromCategoryObservable(categoryId, observableName) : row.top + row.height / 2);
    return y < 0 ? null : { y: y * stretchY, top: row.top * stretchY, bottom: (row.top + row.height) * stretchY };
  };
  const layouts = layoutAnnotations(items.map((item) => ({ ...item, atMs: 0, toMs: SPAN_PX })), {
    plot: { left: 0, right: FRAME_WIDTH_PX, top, bottom },
    frame: { width: FRAME_WIDTH_PX, height: Infinity },
    fontSize: normalizeAxisFontSize(fontSize),
    timeToX: (ms) => ms,
    getRowAnchor,
    // Une zone prend alors l'étendue de ses catégories entières.
    getPlotRows: () => [],
    texts: createAnnotationTexts(),
    collapsible: false,
    openedId: null,
  });
  return Math.max(0, ...layouts.map(bottomOf));
}
