import { BaseGroup } from '../../lib/base-group';
import { BaseGraphic } from '../../lib/base-graphic';
import { DEFAULT_GRAPH_FRIEZE_HEIGHT, DisplayModeEnum, displayModeHasAxisRow, getCategoryGroup, getEffectiveDisplayMode, isCategoryVisible, isStateEndObservable, normalizeCategoryGroups, normalizeGraphFriezeHeight, normalizeGraphFriezeLabels, } from '@actograph/core';
import { FRIEZE_LABEL_OFFSET } from '../../utils/frieze-label-layout.utils';
import { parseProtocolItems } from '../../utils/protocol.utils';
import { safeMoveTo, safeLineTo, safeStrokeLine } from '../../utils/safe-graphics.utils';
import { AXIS_FRIEZE_TICK_LENGTH, AXIS_LABEL_OFFSET, AXIS_TICK_LENGTH, worldLabelOffsetForStretch, worldTickLengthForStretch, } from '../../utils/tick-stretch.utils';
import { AxisStrokeCommitState } from '../../utils/axis-stroke-commit';
import { normalizeAxisFontSize } from '../../types/graph-render-options';
import { measureAxisTextWidth } from '../../utils/text-metrics.utils';
import { Y_AXIS_LAYOUT, getYAxisObservableHeight } from '../../lib/axis-layout.constants';
// ============================================================================
// Constants
// ============================================================================
const AXIS_CONFIG = {
    OFFSET_X: 150,
    OFFSET_Y: 20,
    LINE_WIDTH: 2,
    COLOR: 'black',
};
const TICK_CONFIG = {
    CATEGORY_SPACING: Y_AXIS_LAYOUT.CATEGORY_SPACING,
    TICK_LENGTH: AXIS_TICK_LENGTH,
    FRIEZE_TICK_LENGTH: AXIS_FRIEZE_TICK_LENGTH,
    TICK_WIDTH: 1,
    COLOR: 'black',
};
const LABEL_CONFIG = {
    OFFSET: AXIS_LABEL_OFFSET,
    FONT_FAMILY: 'Arial',
    COLOR: 'black',
};
const ARROW_CONFIG = {
    SIZE: 10,
};
/** Groupes de catégories : écart supplémentaire et bandeau de titre. */
const GROUP_CONFIG = {
    /** Écart ajouté entre deux groupes, en plus de l'écart entre catégories. */
    EXTRA_SPACING: 15,
    /** Marge verticale du bandeau de titre autour du texte (px écran). */
    TITLE_PADDING: 10,
    /**
     * Marge sous la pointe de la flèche quand le groupe du haut a un titre :
     * le titre ne touche pas la flèche (px écran).
     */
    TOP_TITLE_CLEARANCE: 12,
    /** Couleur des titres, légèrement atténuée par rapport aux libellés. */
    TITLE_COLOR: '#4b5563',
};
/**
 * Ordre des catégories sur l'axe Y, de haut en bas : catégories sans groupe
 * d'abord (ordre du protocole), puis chaque groupe dans l'ordre de
 * `categoryGroups`, puis les groupes absents de cette liste dans l'ordre
 * d'apparition. Sans aucun groupe : un seul bloc, l'ordre du protocole.
 */
export function buildCategoryBlocks(categories, categoryGroups) {
    const ungrouped = [];
    const byGroup = new Map();
    for (const category of categories) {
        const group = getCategoryGroup(category);
        if (!group) {
            ungrouped.push(category);
            continue;
        }
        const list = byGroup.get(group);
        if (list)
            list.push(category);
        else
            byGroup.set(group, [category]);
    }
    if (byGroup.size === 0) {
        return [{ group: null, categories: [...categories] }];
    }
    const blocks = [{ group: null, categories: ungrouped }];
    const known = new Set();
    for (const group of categoryGroups) {
        const list = byGroup.get(group.name);
        known.add(group.name);
        if (list)
            blocks.push({ group, categories: list });
    }
    for (const [name, list] of byGroup) {
        if (!known.has(name))
            blocks.push({ group: { name, showTitle: true }, categories: list });
    }
    return blocks;
}
// ============================================================================
// Class
// ============================================================================
export class YAxis extends BaseGroup {
    setFontSize(value) {
        this.fontSize = normalizeAxisFontSize(value);
    }
    /**
     * Options générales de disposition : hauteur des frises et ordre des
     * groupes de catégories. Valeurs par défaut : disposition historique.
     */
    setLayoutOptions(options) {
        this.friezeHeight = normalizeGraphFriezeHeight(options.friezeHeight);
        this.categoryGroups = normalizeCategoryGroups(options.categoryGroups);
        this.friezeLabels = normalizeGraphFriezeLabels(options.friezeLabels);
    }
    /**
     * Écart (monde) réservé de part et d'autre d'une frise quand ses étiquettes
     * peuvent être déportées (`auto`) : une ligne de texte et deux marges, à
     * l'écran quel que soit l'étirement vertical. `null` dans les autres modes :
     * l'écart historique entre catégories est gardé.
     */
    friezeLabelGap() {
        if (this.friezeLabels !== 'auto')
            return null;
        const screenGap = this.fontSize * 1.2 + 2 * FRIEZE_LABEL_OFFSET;
        return Math.max(TICK_CONFIG.CATEGORY_SPACING, screenGap / this.axisStretch.y);
    }
    constructor(app) {
        super(app);
        this.ticks = [];
        this.categories = [];
        this.axisStart = null;
        this.axisEnd = null;
        /**
         * Étirement par axe courant (voir PixiApp.axisStretch). Utilisé pour les
         * marques de tick et la hauteur des frises en espace monde, pas pour les
         * labels (screen-space via AxisLabelOverlay).
         */
        this.axisStretch = { x: 1, y: 1 };
        this.strokeCommit = new AxisStrokeCommitState();
        this.fontSize = 12;
        /** Hauteur affichée d'une frise (px écran), 40 par défaut. */
        this.friezeHeight = DEFAULT_GRAPH_FRIEZE_HEIGHT;
        this.categoryGroups = [];
        /** Étiquettes des frises : en `auto`, l'écart au-dessus d'une frise loge une étiquette déportée. */
        this.friezeLabels = 'off';
        this.groupTitles = [];
        this.displayGraphic = new BaseGraphic(this.app);
        this.paintGraphic = new BaseGraphic(this.app);
        this.paintGraphic.visible = false;
        this.addChild(this.displayGraphic);
        this.addChild(this.paintGraphic);
        this.graphic = this.paintGraphic;
    }
    beginPaint() {
        this.graphic = this.paintGraphic;
        this.paintGraphic.clear();
        this.paintGraphic.x = 0;
        this.paintGraphic.y = 0;
        this.x = 0;
        this.y = 0;
        this.scale.set(1);
        this.rotation = 0;
        this.ticks = [];
        this.groupTitles = [];
        this.strokeCommit.beginPaint();
    }
    commitPaint() {
        if (!this.hasPaintContent()) {
            this.paintGraphic.clear();
            this.graphic = this.displayGraphic;
            this.strokeCommit.commit(false);
            return;
        }
        this.displayGraphic.visible = false;
        this.paintGraphic.visible = true;
        const previousDisplay = this.displayGraphic;
        this.displayGraphic = this.paintGraphic;
        this.paintGraphic = previousDisplay;
        this.paintGraphic.visible = false;
        this.paintGraphic.clear();
        this.graphic = this.displayGraphic;
        this.strokeCommit.commit(true);
    }
    setAxisStretch(stretch) {
        this.axisStretch = stretch;
    }
    getAxisStart() {
        return this.axisStart ? { ...this.axisStart } : null;
    }
    getAxisEnd() {
        return this.axisEnd ? { ...this.axisEnd } : null;
    }
    /**
     * True when the visible display Graphic has committed axis strokes.
     * Overlay labels (ticks in memory) are not enough.
     */
    hasDrawnContent() {
        return this.axisStart !== null && this.strokeCommit.hasDrawnContent();
    }
    /** True when draw() has produced ticks (format overlay can keep their positions). */
    hasTicks() {
        return this.ticks.length > 0;
    }
    /** True when the back buffer has stroke geometry ready to swap in. */
    hasPaintContent() {
        return this.strokeCommit.hasPaintContent(this.paintGraphic);
    }
    getPosFromLabel(label) {
        for (const tick of this.ticks) {
            if (tick.label === label) {
                this.assertTickHasPosition(tick);
                return tick.pos;
            }
            if (tick.isFrieze && tick.category.children) {
                const observable = tick.category.children.find((o) => o.name === label);
                if (observable) {
                    this.assertTickHasPosition(tick);
                    return tick.pos;
                }
            }
        }
        return -1;
    }
    getPosFromCategoryObservable(categoryId, observableName) {
        for (const tick of this.ticks) {
            if (tick.category.id !== categoryId) {
                continue;
            }
            if (tick.isFrieze) {
                if (tick.category.children?.some((child) => child.name === observableName)) {
                    this.assertTickHasPosition(tick);
                    return tick.pos;
                }
                continue;
            }
            if (tick.observable.name === observableName || tick.label === observableName) {
                this.assertTickHasPosition(tick);
                return tick.pos;
            }
        }
        return -1;
    }
    getFriezeInfo(categoryId) {
        const tick = this.ticks.find((t) => t.isFrieze && t.category.id === categoryId);
        if (!tick?.isFrieze || tick.pos === undefined || tick.friezeStartY === undefined ||
            tick.friezeHeight === undefined || tick.friezeEndY === undefined) {
            return null;
        }
        return {
            centerY: tick.pos,
            startY: tick.friezeStartY,
            endY: tick.friezeEndY,
            height: tick.friezeHeight,
        };
    }
    isCategoryBackground(categoryId) {
        const category = this.categories.find((c) => c.id === categoryId);
        if (!category)
            return false;
        return getEffectiveDisplayMode(category) === DisplayModeEnum.Background;
    }
    isCategoryFrieze(categoryId) {
        const category = this.categories.find((c) => c.id === categoryId);
        if (!category)
            return false;
        return getEffectiveDisplayMode(category) === DisplayModeEnum.Frieze;
    }
    getRequiredHeight() {
        const { axisLength } = this.computeAxisLengthAndTicks();
        const extraMargin = 20;
        return axisLength + AXIS_CONFIG.OFFSET_Y + extraMargin;
    }
    /**
     * Position Y de la ligne d'axe X (bas de la liste des catégories), sans
     * nécessiter un appel préalable à draw(). Utilisé par PixiApp pour calculer
     * la hauteur totale requise en tenant compte de la marge réelle des labels
     * d'axe X (voir xAxis.getRequiredBottomMargin()).
     */
    getAxisStartY() {
        const { axisLength } = this.computeAxisLengthAndTicks();
        return axisLength + AXIS_CONFIG.OFFSET_Y;
    }
    setData(observation) {
        super.setData(observation);
        const protocol = observation.protocol;
        if (!protocol) {
            throw new Error('No protocol found');
        }
        // Utilise _items en priorité (format frontend) ou items (format mobile/core)
        const prot = protocol;
        const items = prot._items || prot.items;
        this.categories = items?.length
            ? items
            : parseProtocolItems(protocol);
    }
    setProtocol(protocol) {
        // Utilise _items en priorité (format frontend) ou items (format mobile/core)
        const prot = protocol;
        const items = prot._items || prot.items;
        if (items?.length) {
            this.categories = items;
        }
    }
    clear() {
        this.displayGraphic.clear();
        this.paintGraphic.clear();
        this.ticks = [];
        this.axisStart = null;
        this.axisEnd = null;
        this.strokeCommit.clear();
        super.clear();
    }
    draw() {
        const { axisLength, ticks, groupTitles } = this.computeAxisLengthAndTicks();
        const axisOffsetX = this.computeAxisOffsetX(ticks, groupTitles);
        const yAxisStart = {
            x: axisOffsetX,
            y: axisLength + AXIS_CONFIG.OFFSET_Y,
        };
        const yAxisEnd = {
            x: axisOffsetX,
            y: AXIS_CONFIG.OFFSET_Y,
        };
        this.axisStart = yAxisStart;
        this.axisEnd = yAxisEnd;
        this.ticks = this.convertTicksToAbsolutePositions(ticks, yAxisStart);
        this.groupTitles = groupTitles.map((title) => ({ ...title, pos: yAxisStart.y - title.pos }));
        this.drawAxisLine(yAxisStart, yAxisEnd);
        this.drawArrow(yAxisEnd);
        this.drawTicks(yAxisStart);
        this.strokeCommit.markPaintStrokes();
        this.visible = true;
        this.alpha = 1;
    }
    /**
     * On mobile screens, a fixed 150px left offset wastes horizontal space when labels are short.
     * Estimate the needed label width and keep the offset adaptive, while preserving legacy spacing
     * on larger viewports.
     */
    computeAxisOffsetX(ticks, groupTitles = []) {
        const screenWidth = this.app.screen.width;
        const measuredTickWidth = ticks.reduce((max, tick) => Math.max(max, measureAxisTextWidth(tick.label, this.fontSize, LABEL_CONFIG.FONT_FAMILY, tick.isFrieze ? 'bold' : undefined)), 0);
        const measuredLabelWidth = groupTitles.reduce((max, title) => Math.max(max, measureAxisTextWidth(title.name, this.fontSize, LABEL_CONFIG.FONT_FAMILY, 'bold')), measuredTickWidth);
        const estimatedLabelWidth = Math.min(measuredLabelWidth, screenWidth * 0.35);
        const minOffset = 80;
        const maxOffset = Math.max(AXIS_CONFIG.OFFSET_X, screenWidth * 0.5);
        const estimatedOffset = Math.ceil(estimatedLabelWidth + LABEL_CONFIG.OFFSET + TICK_CONFIG.TICK_LENGTH + 6);
        return Math.max(minOffset, Math.min(maxOffset, estimatedOffset));
    }
    drawAxisLine(start, end) {
        safeMoveTo(this.graphic, start.x, start.y);
        safeLineTo(this.graphic, end.x, end.y);
        this.graphic.setStrokeStyle({
            color: AXIS_CONFIG.COLOR,
            width: AXIS_CONFIG.LINE_WIDTH,
        });
        this.graphic.stroke();
    }
    drawArrow(position) {
        const size = ARROW_CONFIG.SIZE;
        safeMoveTo(this.graphic, position.x, position.y);
        safeLineTo(this.graphic, position.x + size, position.y + size);
        safeLineTo(this.graphic, position.x - size, position.y + size);
        safeLineTo(this.graphic, position.x, position.y);
        this.graphic.closePath();
        this.graphic.fill({ color: AXIS_CONFIG.COLOR });
    }
    drawTicks(axisStart) {
        for (const tick of this.ticks) {
            this.assertTickHasPosition(tick);
            const tickYPos = tick.pos;
            if (tick.isFrieze) {
                this.drawFriezeTick(axisStart.x, tickYPos, tick.label);
            }
            else {
                this.drawNormalTick(axisStart.x, tickYPos, tick.label);
            }
        }
    }
    drawNormalTick(axisX, tickY, _label) {
        // Contre-scale l'étirement horizontal (temps) : une graduation est une
        // marque de repère fixe, elle ne doit pas s'allonger/raccourcir quand
        // l'utilisatrice étire l'axe du temps (voir PixiApp.axisStretch).
        const tickLength = worldTickLengthForStretch(TICK_CONFIG.TICK_LENGTH, this.axisStretch.x);
        safeStrokeLine(this.graphic, axisX - tickLength, tickY, axisX + tickLength, tickY, {
            color: TICK_CONFIG.COLOR,
            width: TICK_CONFIG.TICK_WIDTH,
        });
    }
    drawFriezeTick(axisX, tickY, _label) {
        const tickLength = worldTickLengthForStretch(TICK_CONFIG.FRIEZE_TICK_LENGTH, this.axisStretch.x);
        safeStrokeLine(this.graphic, axisX - tickLength, tickY, axisX + tickLength, tickY, {
            color: TICK_CONFIG.COLOR,
            width: TICK_CONFIG.TICK_WIDTH,
        });
    }
    getLabelDescriptors() {
        if (!this.axisStart) {
            return [];
        }
        const axisX = this.axisStart.x;
        const labelOffset = worldLabelOffsetForStretch(this.axisStretch.x);
        const descriptors = [];
        for (const tick of this.ticks) {
            if (tick.pos === undefined) {
                continue;
            }
            descriptors.push({
                id: `y-tick-${tick.category.id}-${tick.label}`,
                text: tick.label,
                worldX: axisX - labelOffset,
                worldY: tick.pos,
                angleDeg: 0,
                anchorX: 1,
                anchorY: 0.5,
                fontSize: this.fontSize,
                fontFamily: LABEL_CONFIG.FONT_FAMILY,
                fill: LABEL_CONFIG.COLOR,
                fontWeight: tick.isFrieze ? 'bold' : 'normal',
                kind: 'y-tick',
                labelWidth: measureAxisTextWidth(tick.label, this.fontSize, LABEL_CONFIG.FONT_FAMILY, tick.isFrieze ? 'bold' : undefined),
            });
        }
        // Titres de groupe : dans leur bandeau réservé au-dessus du groupe, alignés
        // comme les libellés de catégories (pas de chevauchement vertical).
        for (const title of this.groupTitles) {
            descriptors.push({
                id: `y-group-${title.name}`,
                text: title.name,
                worldX: axisX - labelOffset,
                worldY: title.pos,
                angleDeg: 0,
                anchorX: 1,
                anchorY: 0.5,
                fontSize: this.fontSize,
                fontFamily: LABEL_CONFIG.FONT_FAMILY,
                fill: GROUP_CONFIG.TITLE_COLOR,
                fontWeight: 'bold',
                kind: 'y-group-title',
                labelWidth: measureAxisTextWidth(title.name, this.fontSize, LABEL_CONFIG.FONT_FAMILY, 'bold'),
            });
        }
        return descriptors;
    }
    /** Titres de groupe dessinés (positions absolues), pour les tests et l'export. */
    getGroupTitles() {
        return this.groupTitles.map((title) => ({ ...title }));
    }
    computeAxisLengthAndTicks() {
        let axisLength = 0;
        const ticks = [];
        const groupTitles = [];
        // Reverse blocks, categories and children so protocol order (top-to-bottom)
        // maps to graph Y axis (top-to-bottom). Without reversal the first category
        // ends up at the bottom because Y positions grow downward on screen but the
        // axis draws from bottom (large Y) to top (small Y). Without any group there
        // is a single block in protocol order: historical layout, pixel for pixel.
        const blocks = buildCategoryBlocks(this.categories, this.categoryGroups);
        let lowerBlockHasRows = false;
        let topBlockHasTitle = false;
        for (const block of [...blocks].reverse()) {
            const blockStart = axisLength;
            const blockTicks = ticks.length;
            if (lowerBlockHasRows) {
                // Écart plus large entre deux groupes (réservé avant le bloc).
                axisLength += GROUP_CONFIG.EXTRA_SPACING;
            }
            axisLength = this.layoutCategories(block.categories, axisLength, ticks);
            if (ticks.length === blockTicks) {
                // Bloc sans ligne visible : ni écart ni titre.
                axisLength = blockStart;
                continue;
            }
            lowerBlockHasRows = true;
            topBlockHasTitle = !!block.group?.showTitle;
            if (block.group?.showTitle) {
                const titleHeight = (this.fontSize + GROUP_CONFIG.TITLE_PADDING) / this.axisStretch.y;
                groupTitles.push({ name: block.group.name, pos: axisLength + titleHeight / 2 });
                axisLength += titleHeight;
            }
        }
        if (topBlockHasTitle) {
            // Le premier titre (en haut) reste sous la pointe de la flèche.
            axisLength += GROUP_CONFIG.TOP_TITLE_CLEARANCE / this.axisStretch.y;
        }
        return { axisLength, ticks, groupTitles };
    }
    /** Lignes d'un bloc de catégories, de bas en haut ; renvoie la longueur atteinte. */
    layoutCategories(categories, startLength, ticks) {
        let axisLength = startLength;
        const reversedCategories = [...categories].reverse();
        const labelGap = this.friezeLabelGap();
        // Écart ajouté après la catégorie précédente (en dessous), dans ce bloc.
        let previousGap = null;
        for (const category of reversedCategories) {
            if (!isCategoryVisible(category)) {
                continue;
            }
            const displayMode = getEffectiveDisplayMode(category);
            // Arrière-plan et trait vertical : dessinés sur une cible, sans ligne.
            if (!displayModeHasAxisRow(displayMode)) {
                continue;
            }
            if (!category.children) {
                continue;
            }
            const isFrieze = displayMode === DisplayModeEnum.Frieze;
            if (isFrieze && labelGap !== null && previousGap !== null && previousGap < labelGap) {
                // Sous la frise aussi, une étiquette déportée doit tenir.
                axisLength += labelGap - previousGap;
            }
            if (isFrieze) {
                // Contre-scale la compaction verticale : une frise garde une hauteur
                // affichée fixe même quand l'utilisatrice compacte l'axe Y (voir
                // PixiApp.axisStretch), contrairement aux lignes d'observables
                // normales qui doivent se compacter.
                const worldFriezeHeight = this.friezeHeight / this.axisStretch.y;
                const friezeStartY = axisLength;
                axisLength += worldFriezeHeight;
                ticks.push({
                    label: category.name,
                    pos: friezeStartY + worldFriezeHeight / 2,
                    category,
                    observable: category,
                    isFrieze: true,
                    friezeHeight: worldFriezeHeight,
                    friezeStartY,
                });
            }
            else {
                // L'observable réservé de fin d'état n'a pas de ligne.
                const reversedChildren = category.children
                    .filter((child) => !isStateEndObservable(child))
                    .reverse();
                for (const observable of reversedChildren) {
                    axisLength += getYAxisObservableHeight(this.fontSize);
                    ticks.push({
                        label: observable.name,
                        pos: axisLength,
                        category,
                        observable,
                    });
                }
            }
            const gap = isFrieze && labelGap !== null ? labelGap : TICK_CONFIG.CATEGORY_SPACING;
            axisLength += gap;
            previousGap = gap;
        }
        return axisLength;
    }
    convertTicksToAbsolutePositions(ticks, axisStart) {
        return ticks.map((tick) => {
            this.assertTickHasPosition(tick);
            const absolutePos = axisStart.y - tick.pos;
            let friezeStartY = tick.friezeStartY;
            let friezeEndY = tick.friezeEndY;
            if (tick.isFrieze && tick.friezeStartY !== undefined && tick.friezeHeight !== undefined) {
                const absoluteFriezeBottomY = axisStart.y - tick.friezeStartY;
                const absoluteFriezeTopY = absoluteFriezeBottomY - tick.friezeHeight;
                friezeStartY = absoluteFriezeBottomY;
                friezeEndY = absoluteFriezeTopY;
            }
            return {
                ...tick,
                pos: absolutePos,
                friezeStartY,
                friezeEndY,
            };
        });
    }
    assertTickHasPosition(tick) {
        if (tick.pos === undefined || tick.pos === null) {
            throw new Error(`Tick with label "${tick.label}" has no position`);
        }
    }
}
//# sourceMappingURL=y-axis.js.map