import type { GraphContext } from '../engine/GraphContext';
/** État (segment dessiné) sous le pointeur. */
export interface PlotHitRange {
    observableName: string;
    /** Identifiant du relevé de début (`id`, sinon `tempId`). */
    startReadingId: number | null;
    startReadingTempId: string | null;
    startMs: number;
    /** Instant du relevé qui termine le segment dessiné. */
    endMs: number;
    /** Ce qui termine le segment : état suivant, fin explicite ou STOP. */
    endKind: 'next' | 'explicit' | 'stop';
}
/** Résultat d'un test de position sur le tracé. */
export interface PlotHit {
    categoryId: string;
    /** Catégorie continue (seules celles-ci ont des états). */
    continuous: boolean;
    /** Ligne d'observable sous le point (mode normal), `null` dans une frise. */
    observableName: string | null;
    /** Instant correspondant à l'abscisse du point. */
    timeMs: number;
    /** État sous le point, `null` sur une zone vide de la ligne. */
    range: PlotHitRange | null;
}
export type PlotHitContext = Pick<GraphContext, 'readingsPerCategory' | 'graphRenderOptions' | 'getYPos' | 'getDateTimePos' | 'getAxisBounds' | 'getVisibleXBounds' | 'getFriezeInfo' | 'getEffectiveDisplayMode'> & {
    /** Inverse de `getDateTimePos`. */
    getDateTimeFromPos: (x: number) => Date;
};
/**
 * Catégorie, instant et état sous un point du monde, ou `null` hors du tracé
 * (hors axes, au-delà de la plage visible, entre deux lignes, arrière-plan).
 */
export declare function hitTestPlot(ctx: PlotHitContext, point: {
    x: number;
    y: number;
}): PlotHit | null;
//# sourceMappingURL=plot-hit-test.utils.d.ts.map