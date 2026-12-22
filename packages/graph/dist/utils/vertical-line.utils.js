/**
 * Mode d'affichage « Trait vertical » (catégories ponctuelles).
 *
 * Chaque relevé DATA de la catégorie dessine un trait vertical à sa date, de
 * la couleur de son observable, sur la même cible verticale qu'un
 * arrière-plan : tout le graphe, un groupe (`supportGroupName`) ou une
 * catégorie support (`supportCategoryId`). Calcul pur, sans Pixi : la couche
 * (`VerticalLineLayer`) et les étiquettes (`FriezeLabelOverlay`) le relisent.
 */
import { DisplayModeEnum, ReadingTypeEnum, isCategoryVisible, isStateEndObservable, resolveGraphColor, } from '@actograph/core';
import { getBackgroundZoneForCategory } from './background-zone.utils';
import { isXVisible } from './visible-x-bounds.utils';
/** Épaisseur par défaut d'un trait vertical (px écran à l'étirement 1). */
export const VERTICAL_LINE_DEFAULT_WIDTH = 2;
/** Catégories visibles dessinées en trait vertical, dans l'ordre du protocole. */
export function isVerticalLineCategory(ctx, category) {
    return isCategoryVisible(category) &&
        ctx.getEffectiveDisplayMode(category) === DisplayModeEnum.VerticalLine;
}
function stateEndNames(category) {
    return new Set((category.children ?? [])
        .filter((child) => isStateEndObservable(child))
        .map((child) => child.name));
}
/**
 * Traits d'une catégorie en trait vertical : un par relevé DATA dont la date
 * tombe dans la plage visible (bornes comprises). Cible sans hauteur
 * (catégorie support introuvable ou sans ligne) : aucun trait.
 */
export function collectCategoryVerticalLines(ctx, category, readings) {
    const bounds = ctx.getAxisBounds();
    if (!bounds)
        return [];
    const fullTop = Math.min(bounds.topRight.y, bounds.bottomLeft.y);
    const fullBottom = Math.max(bounds.topRight.y, bounds.bottomLeft.y);
    const zone = getBackgroundZoneForCategory(ctx, category, fullTop, fullBottom);
    if (!(zone.height > 0))
        return [];
    const visibleX = ctx.getVisibleXBounds();
    const excluded = stateEndNames(category);
    const stretchX = ctx.axisStretch.x > 0 ? ctx.axisStretch.x : 1;
    const segments = [];
    let index = 0;
    for (const reading of readings) {
        if (reading.type !== ReadingTypeEnum.DATA)
            continue;
        index += 1;
        const name = reading.name ?? '';
        if (excluded.has(name))
            continue;
        const x = ctx.getDateTimePos(reading.dateTime);
        if (!Number.isFinite(x) || !isXVisible(x, visibleX))
            continue;
        const prefs = ctx.getObservablePreferences(category, name);
        segments.push({
            id: `${category.id}:line:${index}`,
            categoryId: category.id,
            observableName: name,
            x,
            top: zone.topY,
            bottom: zone.topY + zone.height,
            color: resolveGraphColor(prefs),
            width: (prefs?.strokeWidth ?? VERTICAL_LINE_DEFAULT_WIDTH) / stretchX,
            showLabel: prefs?.showLabel !== false,
        });
    }
    return segments;
}
/** Tous les traits verticaux de la scène, dans l'ordre du protocole puis du temps. */
export function collectVerticalLines(ctx) {
    const segments = [];
    for (const { category, readings } of ctx.readingsPerCategory) {
        if (!isVerticalLineCategory(ctx, category))
            continue;
        segments.push(...collectCategoryVerticalLines(ctx, category, readings));
    }
    return segments;
}
/**
 * Étiquettes des traits verticaux (nom de l'observable), pour l'overlay des
 * étiquettes de frise : même option globale (`graphFriezeLabels`), même
 * préférence `showLabel` héritée.
 */
export function collectVerticalLineLabelCandidates(ctx) {
    return collectVerticalLines(ctx)
        .filter((line) => line.showLabel && line.observableName !== '')
        .map((line) => ({
        id: line.id,
        categoryId: line.categoryId,
        text: line.observableName,
        x1: line.x,
        x2: line.x,
        top: line.top,
        bottom: line.bottom,
        background: '#ffffff',
        kind: 'verticalLine',
    }));
}
//# sourceMappingURL=vertical-line.utils.js.map