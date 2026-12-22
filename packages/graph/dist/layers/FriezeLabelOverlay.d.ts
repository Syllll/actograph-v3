import { Container } from 'pixi.js';
import type { GraphFriezeLabelMode } from '@actograph/core';
import { type FriezeLabelCandidate, type FriezeLabelPlacement } from '../utils/frieze-label-layout.utils';
/** Fond blanc semi-opaque derrière une étiquette déportée ou de trait vertical. */
export declare const FRIEZE_LABEL_BACKDROP: {
    readonly color: "#ffffff";
    readonly alpha: 0.85;
    readonly padding: 2;
};
export interface FriezeLabelOverlayProjectors {
    worldToOverlay: (p: {
        x: number;
        y: number;
    }) => {
        x: number;
        y: number;
    };
    /**
     * Bornes utiles en px overlay : bord gauche du tracé (axe Y), fin de la
     * plage visible ou du tracé, et hauteur de l'écran. `null` sans scène.
     */
    getBounds: () => {
        minX: number;
        maxX: number;
        minY: number;
        maxY: number;
    } | null;
}
/**
 * Étiquettes des états dans les frises et des traits verticaux, en espace écran (dans `overlayRoot`,
 * comme `AxisLabelOverlay`) : taille de police fixe quel que soit le zoom,
 * positions recalculées à chaque reprojection (pan, zoom, étirement), sans
 * boucle propre. Les `Text` sont réutilisés d'une passe à l'autre.
 */
export declare class FriezeLabelOverlay {
    readonly container: Container;
    private readonly backdrops;
    private readonly leaders;
    private readonly texts;
    private projectors;
    private candidates;
    private mode;
    private fontSize;
    private readonly widthCache;
    private lastPlacements;
    constructor();
    setProjectors(projectors: FriezeLabelOverlayProjectors): void;
    /**
     * Nouvelle scène : états candidats (monde), mode et taille de police.
     * `recreate` libère les `Text` (textures GPU périmées après un resize ou
     * une restauration du contexte WebGL), comme pour `AxisLabelOverlay`.
     */
    sync(candidates: FriezeLabelCandidate[], options: {
        mode: GraphFriezeLabelMode;
        fontSize: number;
        recreate?: boolean;
    }): void;
    /** Reprojection après pan, zoom ou redimensionnement : même scène. */
    syncPositions(): void;
    /** Placements de la dernière passe (tests, diagnostic). */
    getPlacements(): ReadonlyArray<FriezeLabelPlacement>;
    clear(): void;
    destroy(): void;
    private releaseTexts;
    private measure;
    /**
     * Projection affine monde → overlay (le viewport ne fait que translater et
     * mettre à l'échelle) : trois projections par passe, pas une par état.
     */
    private projectBoxes;
    private apply;
}
//# sourceMappingURL=FriezeLabelOverlay.d.ts.map