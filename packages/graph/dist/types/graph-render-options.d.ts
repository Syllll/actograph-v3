/** Graph-level render options, separate from category protocol preferences. */
import { TimeDisplayFormatEnum, type CategoryGroupMeta, type GraphAxisUnit, type GraphFriezeLabelMode, type OpenStateEndMode } from '@actograph/core';
export type XAxisLabelOrientation = 'auto' | 0 | 45 | -45;
export interface IGraphRenderOptions {
    maskPauses?: boolean;
    timeDisplayFormat?: TimeDisplayFormatEnum;
    timeZone?: string;
    /** Screen pixels, independent of viewport zoom. */
    xAxisFontSize?: number;
    yAxisFontSize?: number;
    xAxisLabelOrientation?: XAxisLabelOrientation;
    /**
     * Unité des graduations calendaires (mode calendrier seulement).
     * `auto` (défaut) suit la durée affichée : des dates sans heures sur une
     * longue durée, des heures en zoomant (voir `resolveAutoCalendarTicks`).
     */
    graphAxisUnit?: GraphAxisUnit;
    /**
     * Origine de l'axe X (mode calendrier) : date `YYYY-MM-DD` dans le fuseau
     * de la chronique ou instant ISO. Remplace la borne de début quand elle
     * précède le premier relevé ; `null` = borne de début historique.
     */
    graphAxisOrigin?: string | null;
    /** Hauteur affichée des frises (px écran, 12 à 80) ; 40 par défaut. */
    graphFriezeHeight?: number;
    /**
     * Étiquettes des états dans les frises : `off` (défaut, aucun texte),
     * `auto` (dans le bandeau, sinon déportée), `inside` (dans le bandeau
     * seulement).
     */
    graphFriezeLabels?: GraphFriezeLabelMode;
    /**
     * Ordre et titres des groupes de catégories (`category.meta.group`).
     * Vide : axe Y historique, sans regroupement.
     */
    categoryGroups?: CategoryGroupMeta[];
    /**
     * Fin d'un état resté ouvert : `lastReading` (défaut, historique) ou
     * `axisEnd` (le dernier état de chaque catégorie continue se prolonge
     * jusqu'à la fin de l'axe quand aucun STOP ne le termine). Voir `normalizeOpenStateEnd` dans core.
     */
    openStateEnd?: OpenStateEndMode;
}
/** `axisEnd` seulement si demandé explicitement ; `lastReading` sinon. */
export declare function normalizeGraphOpenStateEnd(value: unknown): OpenStateEndMode;
export declare const DEFAULT_GRAPH_RENDER_OPTIONS: {
    maskPauses: boolean;
    timeDisplayFormat: TimeDisplayFormatEnum;
    xAxisFontSize: number;
    yAxisFontSize: number;
    xAxisLabelOrientation: XAxisLabelOrientation;
};
/** Invalid legacy metadata falls back to the historical 12px/+45° rendering. */
export declare function normalizeAxisFontSize(value: unknown): number;
export declare function normalizeXAxisLabelOrientation(value: unknown): XAxisLabelOrientation;
export declare function normalizeGraphRenderOptions(options?: IGraphRenderOptions): IGraphRenderOptions;
export declare function hasGraphRenderOptionsChanged(previous: IGraphRenderOptions, next: IGraphRenderOptions): boolean;
export declare function isTimeFormatOnlyChange(previous: IGraphRenderOptions, next: IGraphRenderOptions): boolean;
//# sourceMappingURL=graph-render-options.d.ts.map