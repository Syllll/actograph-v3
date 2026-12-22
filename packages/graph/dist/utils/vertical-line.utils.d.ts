import type { GraphContext } from '../engine/GraphContext';
import type { ProtocolItem } from './protocol.utils';
import type { FriezeLabelCandidate } from './frieze-label-layout.utils';
/** Épaisseur par défaut d'un trait vertical (px écran à l'étirement 1). */
export declare const VERTICAL_LINE_DEFAULT_WIDTH = 2;
/** Un trait vertical, en coordonnées monde (repère du plot). */
export interface VerticalLineSegment {
    id: string;
    categoryId: string;
    observableName: string;
    x: number;
    top: number;
    bottom: number;
    color: string;
    /** Épaisseur monde (déjà divisée par l'étirement horizontal). */
    width: number;
    /** `false` si `showLabel` (observable, ou hérité de la catégorie) vaut `false`. */
    showLabel: boolean;
}
type VerticalLineContext = Pick<GraphContext, 'readingsPerCategory' | 'axisStretch' | 'graphRenderOptions' | 'getAxisBounds' | 'getVisibleXBounds' | 'getDateTimePos' | 'getYPos' | 'getFriezeInfo' | 'getObservablePreferences' | 'getCategoryById' | 'getEffectiveDisplayMode'>;
/** Catégories visibles dessinées en trait vertical, dans l'ordre du protocole. */
export declare function isVerticalLineCategory(ctx: Pick<GraphContext, 'getEffectiveDisplayMode'>, category: ProtocolItem): boolean;
/**
 * Traits d'une catégorie en trait vertical : un par relevé DATA dont la date
 * tombe dans la plage visible (bornes comprises). Cible sans hauteur
 * (catégorie support introuvable ou sans ligne) : aucun trait.
 */
export declare function collectCategoryVerticalLines(ctx: VerticalLineContext, category: ProtocolItem, readings: ReadonlyArray<{
    type?: string;
    name?: string | null;
    dateTime: Date | string;
}>): VerticalLineSegment[];
/** Tous les traits verticaux de la scène, dans l'ordre du protocole puis du temps. */
export declare function collectVerticalLines(ctx: VerticalLineContext): VerticalLineSegment[];
/**
 * Étiquettes des traits verticaux (nom de l'observable), pour l'overlay des
 * étiquettes de frise : même option globale (`graphFriezeLabels`), même
 * préférence `showLabel` héritée.
 */
export declare function collectVerticalLineLabelCandidates(ctx: VerticalLineContext): FriezeLabelCandidate[];
export {};
//# sourceMappingURL=vertical-line.utils.d.ts.map