import { Application } from 'pixi.js';
import type { AxisLabelDescriptor } from '../../layers/AxisLabelOverlay';
import { BaseGroup } from '../../lib/base-group';
import type { IObservation, IProtocolItem } from '@actograph/core';
import { type CategoryGroupMeta, type GraphFriezeLabelMode } from '@actograph/core';
import { ProtocolItem } from '../../utils/protocol.utils';
interface IPosition {
    x: number;
    y: number;
}
/** Bloc de catégories contiguës sur l'axe : hors groupe, ou un groupe. */
interface ICategoryBlock {
    group: CategoryGroupMeta | null;
    categories: ProtocolItem[];
}
/**
 * Ordre des catégories sur l'axe Y, de haut en bas : catégories sans groupe
 * d'abord (ordre du protocole), puis chaque groupe dans l'ordre de
 * `categoryGroups`, puis les groupes absents de cette liste dans l'ordre
 * d'apparition. Sans aucun groupe : un seul bloc, l'ordre du protocole.
 */
export declare function buildCategoryBlocks(categories: readonly ProtocolItem[], categoryGroups: readonly CategoryGroupMeta[]): ICategoryBlock[];
export declare class YAxis extends BaseGroup {
    private displayGraphic;
    private paintGraphic;
    /** Cible de dessin courante (paint buffer pendant beginPaint…commitPaint). */
    private graphic;
    private ticks;
    private categories;
    private axisStart;
    private axisEnd;
    /**
     * Étirement par axe courant (voir PixiApp.axisStretch). Utilisé pour les
     * marques de tick et la hauteur des frises en espace monde, pas pour les
     * labels (screen-space via AxisLabelOverlay).
     */
    private axisStretch;
    private readonly strokeCommit;
    private fontSize;
    /** Hauteur affichée d'une frise (px écran), 40 par défaut. */
    private friezeHeight;
    private categoryGroups;
    /** Étiquettes des frises : en `auto`, l'écart au-dessus d'une frise loge une étiquette déportée. */
    private friezeLabels;
    private groupTitles;
    setFontSize(value: number | undefined): void;
    /**
     * Options générales de disposition : hauteur des frises et ordre des
     * groupes de catégories. Valeurs par défaut : disposition historique.
     */
    setLayoutOptions(options: {
        friezeHeight?: number;
        categoryGroups?: readonly CategoryGroupMeta[] | null;
        friezeLabels?: GraphFriezeLabelMode;
    }): void;
    /**
     * Écart (monde) réservé de part et d'autre d'une frise quand ses étiquettes
     * peuvent être déportées (`auto`) : une ligne de texte et deux marges, à
     * l'écran quel que soit l'étirement vertical. `null` dans les autres modes :
     * l'écart historique entre catégories est gardé.
     */
    private friezeLabelGap;
    constructor(app: Application);
    beginPaint(): void;
    commitPaint(): void;
    setAxisStretch(stretch: {
        x: number;
        y: number;
    }): void;
    getAxisStart(): IPosition | null;
    getAxisEnd(): IPosition | null;
    /**
     * True when the visible display Graphic has committed axis strokes.
     * Overlay labels (ticks in memory) are not enough.
     */
    hasDrawnContent(): boolean;
    /** True when draw() has produced ticks (format overlay can keep their positions). */
    hasTicks(): boolean;
    /** True when the back buffer has stroke geometry ready to swap in. */
    hasPaintContent(): boolean;
    getPosFromLabel(label: string): number;
    getPosFromCategoryObservable(categoryId: string, observableName: string): number;
    getFriezeInfo(categoryId: string): {
        centerY: number;
        startY: number;
        endY: number;
        height: number;
    } | null;
    isCategoryBackground(categoryId: string): boolean;
    isCategoryFrieze(categoryId: string): boolean;
    getRequiredHeight(): number;
    /**
     * Position Y de la ligne d'axe X (bas de la liste des catégories), sans
     * nécessiter un appel préalable à draw(). Utilisé par PixiApp pour calculer
     * la hauteur totale requise en tenant compte de la marge réelle des labels
     * d'axe X (voir xAxis.getRequiredBottomMargin()).
     */
    getAxisStartY(): number;
    setData(observation: IObservation): void;
    setProtocol(protocol: {
        items?: IProtocolItem[];
    }): void;
    clear(): void;
    draw(): void;
    /**
     * On mobile screens, a fixed 150px left offset wastes horizontal space when labels are short.
     * Estimate the needed label width and keep the offset adaptive, while preserving legacy spacing
     * on larger viewports.
     */
    private computeAxisOffsetX;
    private drawAxisLine;
    private drawArrow;
    private drawTicks;
    private drawNormalTick;
    private drawFriezeTick;
    getLabelDescriptors(): AxisLabelDescriptor[];
    /** Titres de groupe dessinés (positions absolues), pour les tests et l'export. */
    getGroupTitles(): ReadonlyArray<{
        name: string;
        pos: number;
    }>;
    private computeAxisLengthAndTicks;
    /** Lignes d'un bloc de catégories, de bas en haut ; renvoie la longueur atteinte. */
    private layoutCategories;
    private convertTicksToAbsolutePositions;
    private assertTickHasPosition;
}
export {};
//# sourceMappingURL=y-axis.d.ts.map