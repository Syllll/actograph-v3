import { toDrawErrorMessage } from '../engine/types';
import { CategoryGraphicsStore } from '../engine/CategoryGraphicsStore';
import { BaseLayer } from './Layer';
import { LayerDoubleBuffer } from './LayerDoubleBuffer';
import { SafeStrokeBatch } from '../utils/safe-graphics.utils';
import { collectCategoryVerticalLines, isVerticalLineCategory, } from '../utils/vertical-line.utils';
/**
 * Traits verticaux des catégories ponctuelles en mode « Trait vertical ».
 * Placée au-dessus des arrière-plans et sous les frises et les séries.
 * Sans catégorie dans ce mode, la couche reste vide.
 */
export class VerticalLineLayer extends BaseLayer {
    constructor(app, patternStore) {
        super('verticalLine');
        this.doubleBuffer = new LayerDoubleBuffer();
        this.container = this.doubleBuffer.root;
        this.graphicsStore = new CategoryGraphicsStore(app, this.doubleBuffer.paintBuffer, patternStore);
    }
    prepare(ctx, options) {
        if (!ctx.getAxisBounds()) {
            return;
        }
        this.graphicsStore.beginPaintCycle(this.doubleBuffer.paintBuffer, () => this.doubleBuffer.clearPaintBuffer());
        for (const categoryEntry of ctx.readingsPerCategory) {
            if (!isVerticalLineCategory(ctx, categoryEntry.category)) {
                this.graphicsStore.clearCategoryGraphic(categoryEntry.category.id);
            }
        }
        for (const categoryEntry of ctx.readingsPerCategory) {
            if (!isVerticalLineCategory(ctx, categoryEntry.category))
                continue;
            try {
                this.drawCategoryLines(categoryEntry, ctx);
            }
            catch (error) {
                options?.onCategoryError?.({
                    layerId: this.id,
                    categoryId: categoryEntry.category.id,
                    categoryName: categoryEntry.category.name,
                    message: toDrawErrorMessage(error),
                });
            }
        }
    }
    commit() {
        this.doubleBuffer.swap();
        this.graphicsStore.finalizeCommit();
        this.doubleBuffer.clearBack();
        this.graphicsStore.setContainer(this.doubleBuffer.paintBuffer);
    }
    clearCategory(categoryId) {
        this.graphicsStore.clearCategoryGraphic(categoryId);
    }
    pruneStaleCategories(activeCategoryIds) {
        this.graphicsStore.pruneStaleCategoryGraphics(activeCategoryIds);
    }
    clearAll() {
        this.graphicsStore.clearAll();
    }
    drawCategoryLines(categoryEntry, ctx) {
        const graphic = this.graphicsStore.getOrCreateGraphic(categoryEntry.category);
        graphic.clear();
        const strokeBatch = new SafeStrokeBatch(graphic);
        for (const line of collectCategoryVerticalLines(ctx, categoryEntry.category, categoryEntry.readings)) {
            strokeBatch.addLine(line.x, line.top, line.x, line.bottom, {
                color: line.color,
                width: line.width,
            });
        }
        strokeBatch.flush();
    }
}
//# sourceMappingURL=VerticalLineLayer.js.map