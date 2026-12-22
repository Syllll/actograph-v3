/**
 * Étiquettes des états dans les frises (option `graphFriezeLabels`).
 *
 * Deux étapes pures, sans Pixi :
 * 1. `collectFriezeLabelCandidates` lit le contexte des couches et produit,
 *    pour chaque état dessiné d'une frise, son rectangle monde et son texte ;
 * 2. `layoutFriezeLabels` reçoit les rectangles projetés à l'écran et les
 *    largeurs de texte, et renvoie les positions : centrée dans le bandeau si
 *    le nom y tient, sinon (mode `auto`) déportée au-dessus ou au-dessous avec
 *    un trait de rappel, sans chevauchement entre étiquettes ; sinon omise.
 *
 * Les traits verticaux (mode d'affichage « Trait vertical ») partagent ce
 * placement : leur étiquette se pose en haut du trait, à côté de lui
 * (`kind: 'verticalLine'`, voir `vertical-line.utils.ts`).
 */
import { type GraphFriezeLabelMode } from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
/** Nombre maximal d'étiquettes traitées par passe de placement. */
export declare const MAX_FRIEZE_LABELS = 2000;
/** Marge intérieure horizontale d'une étiquette dans son bandeau (px écran). */
export declare const FRIEZE_LABEL_PADDING = 4;
/** Écart entre le bandeau et une étiquette déportée (px écran). */
export declare const FRIEZE_LABEL_OFFSET = 4;
/** Écart minimal entre deux étiquettes sur une même ligne (px écran). */
export declare const FRIEZE_LABEL_GAP = 4;
/** Couleur du texte et du trait de rappel des étiquettes déportées. */
export declare const FRIEZE_LABEL_OUTSIDE_COLOR = "#333333";
/** Nature d'une étiquette : état de frise (défaut) ou trait vertical. */
export type FriezeLabelKind = 'state' | 'verticalLine';
/** Écart horizontal entre un trait vertical et son étiquette (px écran). */
export declare const VERTICAL_LINE_LABEL_OFFSET = 3;
/** Nombre de rangées essayées sous le haut d'un trait avant d'omettre l'étiquette. */
export declare const VERTICAL_LINE_LABEL_ROWS = 4;
/**
 * État d'une frise (ou trait vertical, `x1 === x2`), en coordonnées monde
 * (repère du plot).
 */
export interface FriezeLabelCandidate {
    id: string;
    categoryId: string;
    text: string;
    x1: number;
    x2: number;
    /** Haut et bas du bandeau (monde). */
    top: number;
    bottom: number;
    /** Couleur de fond derrière le texte centré (blanc pour un motif). */
    background: string;
    /** Absent : état de frise. */
    kind?: FriezeLabelKind;
}
type CandidateContext = Pick<GraphContext, 'readingsPerCategory' | 'getDateTimePos' | 'getVisibleXBounds' | 'getFriezeInfo' | 'getObservablePreferences' | 'getEffectiveDisplayMode'>;
/**
 * États des frises continues visibles, dans l'ordre du protocole puis du
 * temps. Un observable dont la préférence `showLabel` vaut `false` (propre ou
 * héritée de sa catégorie) n'a pas d'étiquette.
 */
export declare function collectFriezeLabelCandidates(ctx: CandidateContext): FriezeLabelCandidate[];
/** Rectangle écran d'un état, avec la largeur mesurée de son texte. */
export interface FriezeLabelBox {
    id: string;
    text: string;
    textWidth: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
    background: string;
    /** Absent : état de frise. */
    kind?: FriezeLabelKind;
}
export interface FriezeLabelPlacement {
    id: string;
    text: string;
    /** Centre du texte (px écran). */
    x: number;
    y: number;
    fill: string;
    /** `line` : étiquette d'un trait vertical, en haut du trait. */
    placement: 'inside' | 'above' | 'below' | 'line';
    /** Trait de rappel d'une étiquette déportée. */
    leader: {
        x1: number;
        y1: number;
        x2: number;
        y2: number;
    } | null;
}
export interface FriezeLabelLayoutOptions {
    mode: Exclude<GraphFriezeLabelMode, 'off'>;
    fontSize: number;
    /** Bord gauche du tracé (axe Y) : rien ne déborde à gauche. */
    minX: number;
    /** Bord droit utile (fin de la plage visible ou du canvas). */
    maxX: number;
    /** Bornes verticales de l'écran : les bandeaux hors écran sont ignorés. */
    minY?: number;
    maxY?: number;
    maxLabels?: number;
}
/** Texte noir ou blanc selon la luminance relative (WCAG) du fond. */
export declare function contrastTextColor(background: string): '#000000' | '#ffffff';
/**
 * Placement des étiquettes, en px écran. Pur et déterministe : mêmes entrées,
 * mêmes positions. Coût linéaire en nombre d'états visibles (plafonné à
 * `maxLabels`), plus un tri.
 */
export declare function layoutFriezeLabels(boxes: readonly FriezeLabelBox[], options: FriezeLabelLayoutOptions): FriezeLabelPlacement[];
export {};
//# sourceMappingURL=frieze-label-layout.utils.d.ts.map