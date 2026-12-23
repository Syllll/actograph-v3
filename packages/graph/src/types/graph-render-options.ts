/** Graph-level render options, separate from category protocol preferences. */
import {
  normalizeCategoryGroups,
  normalizeGraphAxisOrigin,
  normalizeGraphAxisUnit,
  normalizeGraphFriezeHeight,
  normalizeGraphFriezeLabels,
  TimeDisplayFormatEnum,
  type CategoryGroupMeta,
  type GraphAxisUnit,
  type GraphFriezeLabelMode,
} from '@actograph/core';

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
   * longue durée, des heures en zoomant (voir `time-axis-scale.utils`).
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
   * Trace jusqu'au dernier relevé les états que rien ne termine (chronique
   * dont le relevé Fin manque encore, `meta.endRequired`). `false` par défaut :
   * rendu historique, où un état sans fin n'est pas dessiné.
   */
  drawOpenStates?: boolean;
  /**
   * Ne dessine pas à l'écran les noms des catégories (frises) ni les titres
   * des groupes, et réduit la marge qui leur était réservée : l'hôte les
   * affiche lui-même à côté du canevas, d'après `PixiApp.getRowLayout()`.
   * Les noms des observables (lignes en mode normal) restent dessinés. Les
   * exports d'image dessinent toujours tout. `false` par défaut : rendu
   * historique.
   */
  hideCategoryLabels?: boolean;
}

export const DEFAULT_GRAPH_RENDER_OPTIONS = {
  maskPauses: false,
  timeDisplayFormat: TimeDisplayFormatEnum.Auto,
  xAxisFontSize: 12,
  yAxisFontSize: 12,
  xAxisLabelOrientation: 45 as XAxisLabelOrientation,
};

/** Invalid legacy metadata falls back to the historical 12px/+45° rendering. */
export function normalizeAxisFontSize(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(10, Math.min(24, Math.round(value)))
    : 12;
}

export function normalizeXAxisLabelOrientation(value: unknown): XAxisLabelOrientation {
  return value === 'auto' || value === 0 || value === 45 || value === -45 ? value : 45;
}

export function normalizeGraphRenderOptions(options: IGraphRenderOptions = {}): IGraphRenderOptions {
  return {
    ...options,
    maskPauses: options.maskPauses ?? false,
    timeDisplayFormat: Object.values(TimeDisplayFormatEnum).includes(options.timeDisplayFormat as TimeDisplayFormatEnum)
      ? options.timeDisplayFormat : TimeDisplayFormatEnum.Auto,
    xAxisFontSize: normalizeAxisFontSize(options.xAxisFontSize),
    yAxisFontSize: normalizeAxisFontSize(options.yAxisFontSize),
    xAxisLabelOrientation: normalizeXAxisLabelOrientation(options.xAxisLabelOrientation),
    graphAxisUnit: normalizeGraphAxisUnit(options.graphAxisUnit),
    graphAxisOrigin: normalizeGraphAxisOrigin(options.graphAxisOrigin),
    graphFriezeHeight: normalizeGraphFriezeHeight(options.graphFriezeHeight),
    graphFriezeLabels: normalizeGraphFriezeLabels(options.graphFriezeLabels),
    categoryGroups: normalizeCategoryGroups(options.categoryGroups),
    drawOpenStates: options.drawOpenStates === true,
    hideCategoryLabels: options.hideCategoryLabels === true,
  };
}

function sameCategoryGroups(a: CategoryGroupMeta[] = [], b: CategoryGroupMeta[] = []): boolean {
  return a.length === b.length &&
    a.every((group, index) => group.name === b[index]?.name && group.showTitle === b[index]?.showTitle);
}

/** Options qui changent la disposition de l'axe Y (frises, groupes). */
function hasYLayoutOptionsChanged(a: IGraphRenderOptions, b: IGraphRenderOptions): boolean {
  return a.graphFriezeHeight !== b.graphFriezeHeight ||
    a.graphFriezeLabels !== b.graphFriezeLabels ||
    a.hideCategoryLabels !== b.hideCategoryLabels ||
    !sameCategoryGroups(a.categoryGroups, b.categoryGroups);
}

/** Options qui changent l'échelle ou les graduations de l'axe X. */
function hasAxisScaleOptionsChanged(a: IGraphRenderOptions, b: IGraphRenderOptions): boolean {
  return a.graphAxisUnit !== b.graphAxisUnit || a.graphAxisOrigin !== b.graphAxisOrigin;
}

export function hasGraphRenderOptionsChanged(previous: IGraphRenderOptions, next: IGraphRenderOptions): boolean {
  const a = normalizeGraphRenderOptions(previous);
  const b = normalizeGraphRenderOptions(next);
  return a.timeDisplayFormat !== b.timeDisplayFormat || a.maskPauses !== b.maskPauses ||
    a.timeZone !== b.timeZone || a.xAxisFontSize !== b.xAxisFontSize ||
    a.yAxisFontSize !== b.yAxisFontSize || a.xAxisLabelOrientation !== b.xAxisLabelOrientation ||
    hasAxisScaleOptionsChanged(a, b) || hasYLayoutOptionsChanged(a, b) ||
    a.graphFriezeLabels !== b.graphFriezeLabels || a.drawOpenStates !== b.drawOpenStates;
}

export function isTimeFormatOnlyChange(previous: IGraphRenderOptions, next: IGraphRenderOptions): boolean {
  const a = normalizeGraphRenderOptions(previous);
  const b = normalizeGraphRenderOptions(next);
  // Graduations calendaires ou origine en date seule : le fuseau déplace les
  // graduations ou la borne de début, pas seulement les libellés. En unité
  // `auto`, cela dépend de la durée : voir le retour de xAxis.setGraphRenderOptions.
  const calendarTicksMoved = a.timeZone !== b.timeZone &&
    (a.graphAxisUnit !== 'auto' || a.graphAxisOrigin !== null);
  return (a.timeDisplayFormat !== b.timeDisplayFormat || a.timeZone !== b.timeZone) &&
    a.maskPauses === b.maskPauses && a.xAxisFontSize === b.xAxisFontSize &&
    a.yAxisFontSize === b.yAxisFontSize && a.xAxisLabelOrientation === b.xAxisLabelOrientation &&
    !hasAxisScaleOptionsChanged(a, b) && !hasYLayoutOptionsChanged(a, b) && !calendarTicksMoved &&
    a.graphFriezeLabels === b.graphFriezeLabels;
}
