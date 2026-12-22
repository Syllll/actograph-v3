export interface AxisLabelLayoutItem {
    id: string;
    x: number;
    width: number;
    anchorX?: number;
}
/**
 * Sélectionne les labels dont la boîte horizontale ne chevauche pas le label
 * précédent retenu (parcours gauche → droite). Les ticks d'axe restent inchangés.
 */
export declare function selectNonOverlappingLabels(items: AxisLabelLayoutItem[], padding?: number): Set<string>;
/** Bounds relative to a label's anchor, after rotation in screen pixels. */
export declare function rotatedLabelBounds(width: number, height: number, angleDeg: number, anchorX: number, anchorY?: number): {
    left: number;
    right: number;
    top: number;
    bottom: number;
};
/** Evaluate all candidates before collision filtering so Auto cannot oscillate. */
export declare function resolveAutomaticLabelAngle(items: AxisLabelLayoutItem[], padding?: number): 0 | 45;
//# sourceMappingURL=axis-label-layout.utils.d.ts.map