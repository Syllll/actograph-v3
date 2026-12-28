import { Application } from 'pixi.js';
import type { AxisLabelDescriptor } from '../../layers/AxisLabelOverlay';
import { BaseGroup } from '../../lib/base-group';
import { BaseGraphic } from '../../lib/base-graphic';
import type { IObservation, IProtocolItem } from '@actograph/core';
import {
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  DisplayModeEnum,
  displayModeHasAxisRow,
  getCategoryGroup,
  getEffectiveDisplayMode,
  isCategoryVisible,
  isStateEndObservable,
  normalizeCategoryGroups,
  normalizeGraphFriezeHeight,
  normalizeGraphFriezeLabels,
  type CategoryGroupMeta,
  type GraphFriezeLabelMode,
} from '@actograph/core';
import { FRIEZE_LABEL_OFFSET } from '../../utils/frieze-label-layout.utils';
import { parseProtocolItems, ProtocolItem } from '../../utils/protocol.utils';
import { safeMoveTo, safeLineTo, safeStrokeLine } from '../../utils/safe-graphics.utils';
import {
  AXIS_FRIEZE_TICK_LENGTH,
  AXIS_LABEL_OFFSET,
  AXIS_TICK_LENGTH,
  worldLabelOffsetForStretch,
  worldTickLengthForStretch,
} from '../../utils/tick-stretch.utils';
import { AxisStrokeCommitState } from '../../utils/axis-stroke-commit';
import { normalizeAxisFontSize } from '../../types/graph-render-options';
import { measureAxisTextWidth } from '../../utils/text-metrics.utils';
import { Y_AXIS_LAYOUT, getYAxisObservableHeight } from '../../lib/axis-layout.constants';
import type { GraphRowExtent } from '../../types/row-layout';

// ============================================================================
// Constants
// ============================================================================

const AXIS_CONFIG = {
  OFFSET_X: 150,
  OFFSET_Y: 20,
  LINE_WIDTH: 2,
  COLOR: 'black',
} as const;

const TICK_CONFIG = {
  CATEGORY_SPACING: Y_AXIS_LAYOUT.CATEGORY_SPACING,
  TICK_LENGTH: AXIS_TICK_LENGTH,
  FRIEZE_TICK_LENGTH: AXIS_FRIEZE_TICK_LENGTH,
  TICK_WIDTH: 1,
  COLOR: 'black',
} as const;

const LABEL_CONFIG = {
  OFFSET: AXIS_LABEL_OFFSET,
  FONT_FAMILY: 'Arial',
  COLOR: 'black',
} as const;

/**
 * Marge minimale à gauche de l'axe Y quand les noms de catégorie ne sont pas
 * dessinés : de quoi loger les graduations et le début des libellés inclinés
 * de l'axe X.
 */
export const HIDDEN_LABELS_AXIS_OFFSET_X = 48;

const ARROW_CONFIG = {
  SIZE: 10,
} as const;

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
} as const;

/** Réduction en hauteur demandée par un hôte (`PixiApp.setHostFrame`). */
const HOST_SCALE_CONFIG = {
  /** Plus petite taille des noms (px écran). */
  MIN_FONT_SIZE: 7,
  /** Une frise plus basse ne laisserait voir que son contour (px écran). */
  MIN_FRIEZE_HEIGHT: 6,
  /** Hauteur d'une ligne de texte, pour une taille de 1. */
  LINE_HEIGHT: 1.2,
} as const;

// ============================================================================
// Types
// ============================================================================

interface ITick {
  label: string;
  pos?: number;
  category: ProtocolItem;
  observable: ProtocolItem;
  isFrieze?: boolean;
  friezeHeight?: number;
  friezeStartY?: number;
  friezeEndY?: number;
}

interface IPosition {
  x: number;
  y: number;
}

interface IGroupTitle {
  name: string;
  pos: number;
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
export function buildCategoryBlocks(
  categories: readonly ProtocolItem[],
  categoryGroups: readonly CategoryGroupMeta[],
): ICategoryBlock[] {
  const ungrouped: ProtocolItem[] = [];
  const byGroup = new Map<string, ProtocolItem[]>();
  for (const category of categories) {
    const group = getCategoryGroup(category);
    if (!group) {
      ungrouped.push(category);
      continue;
    }
    const list = byGroup.get(group);
    if (list) list.push(category);
    else byGroup.set(group, [category]);
  }
  if (byGroup.size === 0) {
    return [{ group: null, categories: [...categories] }];
  }
  const blocks: ICategoryBlock[] = [{ group: null, categories: ungrouped }];
  const known = new Set<string>();
  for (const group of categoryGroups) {
    const list = byGroup.get(group.name);
    known.add(group.name);
    if (list) blocks.push({ group, categories: list });
  }
  for (const [name, list] of byGroup) {
    if (!known.has(name)) blocks.push({ group: { name, showTitle: true }, categories: list });
  }
  return blocks;
}

// ============================================================================
// Class
// ============================================================================

export class YAxis extends BaseGroup {
  private displayGraphic: BaseGraphic;
  private paintGraphic: BaseGraphic;
  /** Cible de dessin courante (paint buffer pendant beginPaint…commitPaint). */
  private graphic: BaseGraphic;
  private ticks: ITick[] = [];
  private categories: ProtocolItem[] = [];
  private axisStart: IPosition | null = null;
  private axisEnd: IPosition | null = null;
  /**
   * Étirement par axe courant (voir PixiApp.axisStretch). Utilisé pour les
   * marques de tick et la hauteur des frises en espace monde, pas pour les
   * labels (screen-space via AxisLabelOverlay).
   */
  private axisStretch = { x: 1, y: 1 };
  private readonly strokeCommit = new AxisStrokeCommitState();
  private fontSize = 12;
  /** Hauteur affichée d'une frise (px écran), 40 par défaut. */
  private friezeHeight = DEFAULT_GRAPH_FRIEZE_HEIGHT;
  private categoryGroups: CategoryGroupMeta[] = [];
  /** Étiquettes des frises : en `auto`, l'écart au-dessus d'une frise loge une étiquette déportée. */
  private friezeLabels: GraphFriezeLabelMode = 'off';
  /** Échelle de la vue cadrée (`setFitScale`) : les étiquettes gardent leur taille, le monde non. */
  private fitScale = 1;
  /**
   * Noms des catégories (frises) et titres de groupe non dessinés : l'hôte
   * les affiche. Les noms des observables restent ; la marge ne loge qu'eux.
   */
  private labelsHidden = false;
  private groupTitles: IGroupTitle[] = [];
  /** Abscisse minimale de l'axe : plusieurs graphes empilés s'alignent (`PixiApp.setHostFrame`). */
  private minOffsetX = 0;

  /** Hauteur voulue par l'hôte, de 0,3 à 1. `axisStretch.y` la contient déjà. */
  private hostScale = 1;

  public setMinOffsetX(value: number): void {
    this.minOffsetX = value;
  }

  public setHostScale(value: number): void {
    this.hostScale = value;
  }

  /**
   * Taille des noms (px écran) : celle de la chronique, réduite quand l'hôte
   * réduit la hauteur au point que deux lignes voisines se toucheraient. Des
   * noms déjà serrés dans la chronique rapetissent dans la même proportion.
   */
  public getLabelFontSize(): number {
    const { fontSize, hostScale } = this;
    if (hostScale === 1) return fontSize;
    const { MIN_FONT_SIZE, LINE_HEIGHT } = HOST_SCALE_CONFIG;
    // Plus petit écart entre deux noms : deux observables, ou une frise et l'observable du dessous.
    const largest = (stretch: number, friezeHeight: number) => Math.min(
      getYAxisObservableHeight(fontSize) * stretch,
      TICK_CONFIG.CATEGORY_SPACING * stretch + friezeHeight / 2,
    ) / LINE_HEIGHT;
    const own = Math.min(fontSize, largest(this.axisStretch.y / hostScale, this.friezeHeight));
    const size = fontSize * Math.min(1, largest(this.axisStretch.y, this.hostFriezeHeight()) / own);
    return Math.max(MIN_FONT_SIZE, Math.floor(size * 2) / 2);
  }

  /** Hauteur affichée d'une frise (px écran), réduction de l'hôte comprise. */
  private hostFriezeHeight(): number {
    return Math.max(HOST_SCALE_CONFIG.MIN_FRIEZE_HEIGHT, this.friezeHeight * this.hostScale);
  }

  public setFontSize(value: number | undefined): void {
    this.fontSize = normalizeAxisFontSize(value);
  }

  /**
   * Options générales de disposition : hauteur des frises et ordre des
   * groupes de catégories. Valeurs par défaut : disposition historique.
   */
  public setLayoutOptions(options: {
    friezeHeight?: number;
    categoryGroups?: readonly CategoryGroupMeta[] | null;
    friezeLabels?: GraphFriezeLabelMode;
    hideLabels?: boolean;
  }): void {
    this.friezeHeight = normalizeGraphFriezeHeight(options.friezeHeight);
    this.categoryGroups = normalizeCategoryGroups(options.categoryGroups);
    this.friezeLabels = normalizeGraphFriezeLabels(options.friezeLabels);
    this.labelsHidden = options.hideLabels === true;
  }

  /**
   * Libellés masqués ou non, sans toucher aux autres options (l'export les
   * rétablit le temps de la capture). Effet au prochain dessin.
   */
  public setLabelsHidden(hidden: boolean): void {
    this.labelsHidden = hidden;
  }

  public areLabelsHidden(): boolean {
    return this.labelsHidden;
  }

  /**
   * Écart (monde) réservé de part et d'autre d'une frise quand ses étiquettes
   * peuvent être déportées (`auto`) : une ligne de texte et deux marges, à
   * l'écran quel que soit l'étirement vertical. `null` dans les autres modes :
   * l'écart historique entre catégories est gardé.
   */
  private friezeLabelGap(): number | null {
    if (this.friezeLabels !== 'auto') return null;
    return Math.max(TICK_CONFIG.CATEGORY_SPACING, this.friezeLabelScreenGap() / this.axisStretch.y);
  }

  /** Une ligne d'étiquette et ses deux marges (px écran). */
  private friezeLabelScreenGap(): number {
    return this.getLabelFontSize() * 1.2 + (1 + this.hostScale) * FRIEZE_LABEL_OFFSET;
  }

  /**
   * Place (px écran) entre la frise du bas et l'axe X pour ses étiquettes
   * déportées, sinon écrites sur les dates. 0 si la ligne du bas n'est pas une
   * frise ou hors du mode `auto`.
   */
  public getAxisLabelGapPx(): number {
    if (this.friezeLabels !== 'auto') return 0;
    const lowest = this.computeAxisLengthAndTicks().ticks[0];
    return lowest?.isFrieze ? this.friezeLabelScreenGap() : 0;
  }

  /**
   * Échelle à laquelle la vue sera cadrée. Quand beaucoup de lignes réduisent
   * le graphe, la place au-dessus de l'axe X est agrandie d'autant pour garder
   * la hauteur d'une étiquette à l'écran. Effet au prochain dessin.
   */
  public setFitScale(scale: number): void {
    this.fitScale = Number.isFinite(scale) && scale > 0 ? Math.min(1, scale) : 1;
  }

  public getFitScale(): number {
    return this.fitScale;
  }

  constructor(app: Application) {
    super(app);
    this.displayGraphic = new BaseGraphic(this.app);
    this.paintGraphic = new BaseGraphic(this.app);
    this.paintGraphic.visible = false;
    this.addChild(this.displayGraphic);
    this.addChild(this.paintGraphic);
    this.graphic = this.paintGraphic;
  }

  public beginPaint(): void {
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

  public commitPaint(): void {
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

  public setAxisStretch(stretch: { x: number; y: number }): void {
    this.axisStretch = stretch;
  }

  public getAxisStart(): IPosition | null {
    return this.axisStart ? { ...this.axisStart } : null;
  }

  public getAxisEnd(): IPosition | null {
    return this.axisEnd ? { ...this.axisEnd } : null;
  }

  /**
   * Abscisse de l'axe dessiné, sans copie : lue pour chaque relevé par
   * `xAxis.getPosFromDateTime`. `null` avant le premier dessin.
   */
  public getDrawnAxisStartX(): number | null {
    return this.axisStart ? this.axisStart.x : null;
  }

  /**
   * True when the visible display Graphic has committed axis strokes.
   * Overlay labels (ticks in memory) are not enough.
   */
  public hasDrawnContent(): boolean {
    return this.axisStart !== null && this.strokeCommit.hasDrawnContent();
  }

  /** True when draw() has produced ticks (format overlay can keep their positions). */
  public hasTicks(): boolean {
    return this.ticks.length > 0;
  }

  /** True when the back buffer has stroke geometry ready to swap in. */
  public hasPaintContent(): boolean {
    return this.strokeCommit.hasPaintContent(this.paintGraphic);
  }

  public getPosFromLabel(label: string): number {
    for (const tick of this.ticks) {
      if (tick.label === label) {
        this.assertTickHasPosition(tick);
        return tick.pos;
      }

      if (tick.isFrieze && tick.category.children) {
        const observable = tick.category.children.find((o: IProtocolItem) => o.name === label);
        if (observable) {
          this.assertTickHasPosition(tick);
          return tick.pos;
        }
      }
    }

    return -1;
  }

  public getPosFromCategoryObservable(categoryId: string, observableName: string): number {
    for (const tick of this.ticks) {
      if (tick.category.id !== categoryId) {
        continue;
      }

      if (tick.isFrieze) {
        if (
          tick.category.children?.some(
            (child: IProtocolItem) => child.name === observableName,
          )
        ) {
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

  public getFriezeInfo(categoryId: string): {
    centerY: number;
    startY: number;
    endY: number;
    height: number;
  } | null {
    const tick = this.ticks.find(
      (t) => t.isFrieze && t.category.id === categoryId
    );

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

  public isCategoryBackground(categoryId: string): boolean {
    const category = this.categories.find((c) => c.id === categoryId);
    if (!category) return false;
    return getEffectiveDisplayMode(category) === DisplayModeEnum.Background;
  }

  public isCategoryFrieze(categoryId: string): boolean {
    const category = this.categories.find((c) => c.id === categoryId);
    if (!category) return false;
    return getEffectiveDisplayMode(category) === DisplayModeEnum.Frieze;
  }

  public getRequiredHeight(): number {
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
  public getAxisStartY(): number {
    const { axisLength } = this.computeAxisLengthAndTicks();
    return axisLength + AXIS_CONFIG.OFFSET_Y;
  }

  public setData(observation: IObservation): void {
    super.setData(observation);

    const protocol = observation.protocol;
    if (!protocol) {
      throw new Error('No protocol found');
    }

    // Utilise _items en priorité (format frontend) ou items (format mobile/core)
    const prot = protocol as any;
    const items = prot._items || prot.items;
    this.categories = items?.length
      ? items
      : parseProtocolItems(protocol);
  }

  public setProtocol(protocol: { items?: IProtocolItem[] }): void {
    // Utilise _items en priorité (format frontend) ou items (format mobile/core)
    const prot = protocol as any;
    const items = prot._items || prot.items;
    if (items?.length) {
      this.categories = items;
    }
  }

  public clear(): void {
    this.displayGraphic.clear();
    this.paintGraphic.clear();
    this.ticks = [];
    this.axisStart = null;
    this.axisEnd = null;
    this.strokeCommit.clear();
    super.clear();
  }

  /**
   * Abscisse de l'axe (début de l'axe X), sans nécessiter un appel préalable
   * à draw() : l'axe X en déduit sa longueur, donc la densité de ses
   * graduations, dès le premier calcul.
   */
  public getAxisStartX(): number {
    const { ticks, groupTitles } = this.computeAxisLengthAndTicks();
    return this.computeAxisOffsetX(ticks, groupTitles);
  }

  public draw(): void {
    const { axisLength, ticks, groupTitles } = this.computeAxisLengthAndTicks();
    const axisOffsetX = this.computeAxisOffsetX(ticks, groupTitles);

    const yAxisStart: IPosition = {
      x: axisOffsetX,
      y: axisLength + AXIS_CONFIG.OFFSET_Y,
    };
    const yAxisEnd: IPosition = {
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
  private computeAxisOffsetX(ticks: ITick[], groupTitles: IGroupTitle[] = []): number {
    if (this.labelsHidden) {
      // Seuls les noms des observables (lignes normales) restent à loger.
      const shown = ticks.filter((tick) => !tick.isFrieze);
      if (shown.length === 0) return HIDDEN_LABELS_AXIS_OFFSET_X;
      return Math.max(HIDDEN_LABELS_AXIS_OFFSET_X, this.measuredAxisOffsetX(shown, []));
    }
    return Math.max(this.minOffsetX, this.measuredAxisOffsetX(ticks, groupTitles));
  }

  private measuredAxisOffsetX(ticks: ITick[], groupTitles: IGroupTitle[]): number {
    const screenWidth = this.app.screen.width;
    const fontSize = this.getLabelFontSize();
    const measuredTickWidth = ticks.reduce((max, tick) => Math.max(max,
      measureAxisTextWidth(tick.label, fontSize, LABEL_CONFIG.FONT_FAMILY)), 0);
    const measuredLabelWidth = groupTitles.reduce((max, title) => Math.max(max,
      measureAxisTextWidth(title.name, fontSize, LABEL_CONFIG.FONT_FAMILY, 'bold')),
    measuredTickWidth);
    const estimatedLabelWidth = Math.min(measuredLabelWidth, screenWidth * 0.35);

    const minOffset = 80;
    const maxOffset = Math.max(AXIS_CONFIG.OFFSET_X, screenWidth * 0.5);
    const estimatedOffset = Math.ceil(
      estimatedLabelWidth + LABEL_CONFIG.OFFSET + TICK_CONFIG.TICK_LENGTH + 6
    );

    return Math.max(minOffset, Math.min(maxOffset, estimatedOffset));
  }

  private drawAxisLine(start: IPosition, end: IPosition): void {
    safeMoveTo(this.graphic, start.x, start.y);
    safeLineTo(this.graphic, end.x, end.y);
    this.graphic.setStrokeStyle({
      color: AXIS_CONFIG.COLOR,
      width: AXIS_CONFIG.LINE_WIDTH,
    });
    this.graphic.stroke();
  }

  private drawArrow(position: IPosition): void {
    const size = ARROW_CONFIG.SIZE;
    safeMoveTo(this.graphic, position.x, position.y);
    safeLineTo(this.graphic, position.x + size, position.y + size);
    safeLineTo(this.graphic, position.x - size, position.y + size);
    safeLineTo(this.graphic, position.x, position.y);
    this.graphic.closePath();
    this.graphic.fill({ color: AXIS_CONFIG.COLOR });
  }

  private drawTicks(axisStart: IPosition): void {
    for (const tick of this.ticks) {
      this.assertTickHasPosition(tick);
      const tickYPos = tick.pos;

      if (tick.isFrieze) {
        this.drawFriezeTick(axisStart.x, tickYPos, tick.label);
      } else {
        this.drawNormalTick(axisStart.x, tickYPos, tick.label);
      }
    }
  }

  private drawNormalTick(axisX: number, tickY: number, _label: string): void {
    // Contre-scale l'étirement horizontal (temps) : une graduation est une
    // marque de repère fixe, elle ne doit pas s'allonger/raccourcir quand
    // l'utilisatrice étire l'axe du temps (voir PixiApp.axisStretch).
    const tickLength = worldTickLengthForStretch(
      TICK_CONFIG.TICK_LENGTH,
      this.axisStretch.x,
    );
    safeStrokeLine(
      this.graphic,
      axisX - tickLength,
      tickY,
      axisX + tickLength,
      tickY,
      {
        color: TICK_CONFIG.COLOR,
        width: TICK_CONFIG.TICK_WIDTH / this.hostScale,
      },
    );

  }

  private drawFriezeTick(axisX: number, tickY: number, _label: string): void {
    const tickLength = worldTickLengthForStretch(
      TICK_CONFIG.FRIEZE_TICK_LENGTH,
      this.axisStretch.x,
    );
    safeStrokeLine(
      this.graphic,
      axisX - tickLength,
      tickY,
      axisX + tickLength,
      tickY,
      {
        color: TICK_CONFIG.COLOR,
        width: TICK_CONFIG.TICK_WIDTH / this.hostScale,
      },
    );

  }

  public getLabelDescriptors(): AxisLabelDescriptor[] {
    if (!this.axisStart) {
      return [];
    }

    const axisX = this.axisStart.x;
    const labelOffset = worldLabelOffsetForStretch(this.axisStretch.x);
    const fontSize = this.getLabelFontSize();
    const descriptors: AxisLabelDescriptor[] = [];

    for (const tick of this.ticks) {
      if (tick.pos === undefined || (this.labelsHidden && tick.isFrieze)) {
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
        fontSize,
        fontFamily: LABEL_CONFIG.FONT_FAMILY,
        fill: LABEL_CONFIG.COLOR,
        // Un seul poids pour les noms de lignes, frise ou observable : le gras
        // est réservé aux titres de groupe.
        fontWeight: 'normal',
        kind: 'y-tick',
        labelWidth: measureAxisTextWidth(tick.label, fontSize, LABEL_CONFIG.FONT_FAMILY),
      });
    }

    // Titres de groupe : dans leur bandeau réservé au-dessus du groupe, alignés
    // comme les libellés de catégories (pas de chevauchement vertical).
    for (const title of this.labelsHidden ? [] : this.groupTitles) {
      descriptors.push({
        id: `y-group-${title.name}`,
        text: title.name,
        worldX: axisX - labelOffset,
        worldY: title.pos,
        angleDeg: 0,
        anchorX: 1,
        anchorY: 0.5,
        fontSize,
        fontFamily: LABEL_CONFIG.FONT_FAMILY,
        fill: GROUP_CONFIG.TITLE_COLOR,
        fontWeight: 'bold',
        kind: 'y-group-title',
        labelWidth: measureAxisTextWidth(title.name, fontSize, LABEL_CONFIG.FONT_FAMILY, 'bold'),
      });
    }

    return descriptors;
  }

  /** Titres de groupe dessinés (positions absolues), pour les tests et l'export. */
  public getGroupTitles(): ReadonlyArray<{ name: string; pos: number }> {
    return this.groupTitles.map((title) => ({ ...title }));
  }

  /** Hauteur (monde) du bandeau d'un titre de groupe, constante à l'écran. */
  private groupTitleHeight(): number {
    return (this.getLabelFontSize() + GROUP_CONFIG.TITLE_PADDING * this.hostScale) / this.axisStretch.y;
  }

  /** Haut (monde) du bandeau de titre d'un groupe, `null` sans titre dessiné. */
  public getGroupTitleTop(groupName: string): number | null {
    const title = this.groupTitles.find((candidate) => candidate.name === groupName);
    return title ? title.pos - this.groupTitleHeight() / 2 : null;
  }

  /**
   * Lignes dessinées, de haut en bas, en coordonnées monde de l'axe (comme
   * `getFriezeInfo`). Une frise occupe sa bande ; une catégorie d'observables
   * va d'une demi-ligne au-dessus de son premier observable à une demi-ligne
   * sous le dernier ; un titre de groupe occupe son bandeau réservé. Vide
   * avant le premier dessin. Lecture seule : ne change rien au rendu.
   */
  public getRowExtents(): GraphRowExtent[] {
    if (!this.axisStart) return [];
    const rows: GraphRowExtent[] = [];
    const byCategory = new Map<string, { category: ProtocolItem; top: number; bottom: number }>();
    const halfRow = getYAxisObservableHeight(this.fontSize) / 2;
    for (const tick of this.ticks) {
      if (tick.pos === undefined) continue;
      let top: number;
      let bottom: number;
      if (tick.isFrieze && tick.friezeStartY !== undefined && tick.friezeEndY !== undefined) {
        top = Math.min(tick.friezeStartY, tick.friezeEndY);
        bottom = Math.max(tick.friezeStartY, tick.friezeEndY);
      } else {
        top = tick.pos - halfRow;
        bottom = tick.pos + halfRow;
      }
      const existing = byCategory.get(tick.category.id);
      if (existing) {
        existing.top = Math.min(existing.top, top);
        existing.bottom = Math.max(existing.bottom, bottom);
      } else {
        byCategory.set(tick.category.id, { category: tick.category, top, bottom });
      }
    }
    for (const { category, top, bottom } of byCategory.values()) {
      const groupName = getCategoryGroup(category);
      rows.push({
        kind: 'category',
        categoryId: category.id,
        ...(groupName ? { groupName } : {}),
        top,
        height: bottom - top,
        displayMode: getEffectiveDisplayMode(category),
      });
    }
    const titleHeight = this.groupTitleHeight();
    for (const title of this.groupTitles) {
      rows.push({
        kind: 'group-title',
        groupName: title.name,
        top: title.pos - titleHeight / 2,
        height: titleHeight,
        displayMode: null,
      });
    }
    return rows.sort((a, b) => a.top - b.top);
  }

  private computeAxisLengthAndTicks(): {
    axisLength: number;
    ticks: ITick[];
    groupTitles: IGroupTitle[];
  } {
    let axisLength = 0;
    const ticks: ITick[] = [];
    const groupTitles: IGroupTitle[] = [];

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
        const titleHeight = this.groupTitleHeight();
        groupTitles.push({ name: block.group.name, pos: axisLength + titleHeight / 2 });
        axisLength += titleHeight;
      }
    }
    if (topBlockHasTitle) {
      // Le premier titre (en haut) reste sous la pointe de la flèche.
      axisLength += GROUP_CONFIG.TOP_TITLE_CLEARANCE * this.hostScale / this.axisStretch.y;
    }

    return { axisLength, ticks, groupTitles };
  }

  /** Lignes d'un bloc de catégories, de bas en haut ; renvoie la longueur atteinte. */
  private layoutCategories(categories: ProtocolItem[], startLength: number, ticks: ITick[]): number {
    let axisLength = startLength;
    const reversedCategories = [...categories].reverse();
    const labelGap = this.friezeLabelGap();
    // Écart ajouté après la catégorie précédente (en dessous), dans ce bloc.
    let previousGap: number | null = null;

    for (const category of reversedCategories) {
      if (!isCategoryVisible(category)) {
        continue;
      }

      const displayMode = getEffectiveDisplayMode(category);

      // Arrière-plan et trait vertical : dessinés sur une cible, sans ligne.
      if (!displayModeHasAxisRow(displayMode)) {
        continue;
      }

      const isFrieze = displayMode === DisplayModeEnum.Frieze;
      // Une frise sans observable garde son bandeau, que la liste soit vide
      // ou absente (catégorie tout juste créée) : même rendu dans les deux cas.
      if (!category.children && !isFrieze) {
        continue;
      }
      if (isFrieze && labelGap !== null && previousGap !== null && previousGap < labelGap) {
        // Sous la frise aussi, une étiquette déportée doit tenir.
        axisLength += labelGap - previousGap;
      }
      if (isFrieze && labelGap !== null && ticks.length === 0) {
        // Frise du bas : ses étiquettes tiennent au-dessus de l'axe X.
        axisLength += this.friezeLabelScreenGap() / (this.axisStretch.y * this.fitScale);
      }

      if (isFrieze) {
        // Contre-scale la compaction verticale : une frise garde une hauteur
        // affichée fixe même quand l'utilisatrice compacte l'axe Y (voir
        // PixiApp.axisStretch), contrairement aux lignes d'observables
        // normales qui doivent se compacter.
        const worldFriezeHeight = this.hostFriezeHeight() / this.axisStretch.y;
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
      } else {
        // L'observable réservé de fin d'état n'a pas de ligne.
        const reversedChildren = (category.children ?? [])
          .filter((child: IProtocolItem) => !isStateEndObservable(child))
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

  private convertTicksToAbsolutePositions(ticks: ITick[], axisStart: IPosition): ITick[] {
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

  private assertTickHasPosition(tick: ITick): asserts tick is ITick & { pos: number } {
    if (tick.pos === undefined || tick.pos === null) {
      throw new Error(`Tick with label "${tick.label}" has no position`);
    }
  }
}

