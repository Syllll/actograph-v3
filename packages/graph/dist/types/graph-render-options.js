/** Graph-level render options, separate from category protocol preferences. */
import { normalizeCategoryGroups, normalizeGraphAxisOrigin, normalizeGraphAxisUnit, normalizeGraphFriezeHeight, normalizeGraphFriezeLabels, TimeDisplayFormatEnum, } from '@actograph/core';
/** `axisEnd` seulement si demandé explicitement ; `lastReading` sinon. */
export function normalizeGraphOpenStateEnd(value) {
    return value === 'axisEnd' ? 'axisEnd' : 'lastReading';
}
export const DEFAULT_GRAPH_RENDER_OPTIONS = {
    maskPauses: false,
    timeDisplayFormat: TimeDisplayFormatEnum.Auto,
    xAxisFontSize: 12,
    yAxisFontSize: 12,
    xAxisLabelOrientation: 45,
};
/** Invalid legacy metadata falls back to the historical 12px/+45° rendering. */
export function normalizeAxisFontSize(value) {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.max(10, Math.min(24, Math.round(value)))
        : 12;
}
export function normalizeXAxisLabelOrientation(value) {
    return value === 'auto' || value === 0 || value === 45 || value === -45 ? value : 45;
}
export function normalizeGraphRenderOptions(options = {}) {
    return {
        ...options,
        maskPauses: options.maskPauses ?? false,
        timeDisplayFormat: Object.values(TimeDisplayFormatEnum).includes(options.timeDisplayFormat)
            ? options.timeDisplayFormat : TimeDisplayFormatEnum.Auto,
        xAxisFontSize: normalizeAxisFontSize(options.xAxisFontSize),
        yAxisFontSize: normalizeAxisFontSize(options.yAxisFontSize),
        xAxisLabelOrientation: normalizeXAxisLabelOrientation(options.xAxisLabelOrientation),
        graphAxisUnit: normalizeGraphAxisUnit(options.graphAxisUnit),
        graphAxisOrigin: normalizeGraphAxisOrigin(options.graphAxisOrigin),
        graphFriezeHeight: normalizeGraphFriezeHeight(options.graphFriezeHeight),
        graphFriezeLabels: normalizeGraphFriezeLabels(options.graphFriezeLabels),
        categoryGroups: normalizeCategoryGroups(options.categoryGroups),
        openStateEnd: normalizeGraphOpenStateEnd(options.openStateEnd),
    };
}
function sameCategoryGroups(a = [], b = []) {
    return a.length === b.length &&
        a.every((group, index) => group.name === b[index]?.name && group.showTitle === b[index]?.showTitle);
}
/** Options qui changent la disposition de l'axe Y (frises, groupes). */
function hasYLayoutOptionsChanged(a, b) {
    return a.graphFriezeHeight !== b.graphFriezeHeight ||
        a.graphFriezeLabels !== b.graphFriezeLabels ||
        !sameCategoryGroups(a.categoryGroups, b.categoryGroups);
}
/** Options qui changent l'échelle ou les graduations de l'axe X. */
function hasAxisScaleOptionsChanged(a, b) {
    return a.graphAxisUnit !== b.graphAxisUnit || a.graphAxisOrigin !== b.graphAxisOrigin ||
        a.openStateEnd !== b.openStateEnd;
}
export function hasGraphRenderOptionsChanged(previous, next) {
    const a = normalizeGraphRenderOptions(previous);
    const b = normalizeGraphRenderOptions(next);
    return a.timeDisplayFormat !== b.timeDisplayFormat || a.maskPauses !== b.maskPauses ||
        a.timeZone !== b.timeZone || a.xAxisFontSize !== b.xAxisFontSize ||
        a.yAxisFontSize !== b.yAxisFontSize || a.xAxisLabelOrientation !== b.xAxisLabelOrientation ||
        hasAxisScaleOptionsChanged(a, b) || hasYLayoutOptionsChanged(a, b) ||
        a.graphFriezeLabels !== b.graphFriezeLabels;
}
export function isTimeFormatOnlyChange(previous, next) {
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
//# sourceMappingURL=graph-render-options.js.map