import { Application, Container } from 'pixi.js';
import type { GraphContext, CategoryReadingsEntry } from '../engine/GraphContext';
import type { LayerPrepareOptions } from '../engine/types';
import { toDrawErrorMessage } from '../engine/types';
import { CategoryGraphicsStore } from '../engine/CategoryGraphicsStore';
import type { PatternTextureStore } from '../gpu/PatternTextureStore';
import { BaseLayer } from './Layer';
import { LayerDoubleBuffer } from './LayerDoubleBuffer';
import { SafeStrokeBatch } from '../utils/safe-graphics.utils';
import { BackgroundContrast, HALO_OVERHANG } from '../utils/background-contrast.utils';
import {
  collectCategoryVerticalLines,
  isVerticalLineCategory,
} from '../utils/vertical-line.utils';

/**
 * Traits verticaux des catégories ponctuelles en mode « Trait vertical ».
 * Placée au-dessus des arrière-plans et des frises, sous les séries.
 * Sans catégorie dans ce mode, la couche reste vide.
 */
export class VerticalLineLayer extends BaseLayer {
  readonly container: Container;
  private readonly doubleBuffer: LayerDoubleBuffer;
  private readonly graphicsStore: CategoryGraphicsStore;

  constructor(
    app: Application,
    patternStore: PatternTextureStore,
  ) {
    super('verticalLine');
    this.doubleBuffer = new LayerDoubleBuffer();
    this.container = this.doubleBuffer.root;
    this.graphicsStore = new CategoryGraphicsStore(app, this.doubleBuffer.paintBuffer, patternStore);
  }

  prepare(ctx: GraphContext, options?: LayerPrepareOptions): void {
    if (!ctx.getAxisBounds()) {
      return;
    }

    this.graphicsStore.beginPaintCycle(this.doubleBuffer.paintBuffer, () =>
      this.doubleBuffer.clearPaintBuffer(),
    );

    for (const categoryEntry of ctx.readingsPerCategory) {
      if (!isVerticalLineCategory(ctx, categoryEntry.category)) {
        this.graphicsStore.clearCategoryGraphic(categoryEntry.category.id);
      }
    }

    const contrast = new BackgroundContrast(ctx);
    for (const categoryEntry of ctx.readingsPerCategory) {
      if (!isVerticalLineCategory(ctx, categoryEntry.category)) continue;
      try {
        this.drawCategoryLines(categoryEntry, ctx, contrast);
      } catch (error) {
        options?.onCategoryError?.({
          layerId: this.id,
          categoryId: categoryEntry.category.id,
          categoryName: categoryEntry.category.name,
          message: toDrawErrorMessage(error),
        });
      }
    }
  }

  commit(): void {
    this.doubleBuffer.swap();
    this.graphicsStore.finalizeCommit();
    this.doubleBuffer.clearBack();
    this.graphicsStore.setContainer(this.doubleBuffer.paintBuffer);
  }

  clearCategory(categoryId: string): void {
    this.graphicsStore.clearCategoryGraphic(categoryId);
  }

  pruneStaleCategories(activeCategoryIds: Set<string>): void {
    this.graphicsStore.pruneStaleCategoryGraphics(activeCategoryIds);
  }

  clearAll(): void {
    this.graphicsStore.clearAll();
  }

  private drawCategoryLines(
    categoryEntry: CategoryReadingsEntry,
    ctx: GraphContext,
    contrast: BackgroundContrast,
  ): void {
    const graphic = this.graphicsStore.getOrCreateGraphic(categoryEntry.category);
    graphic.clear();
    const lines = collectCategoryVerticalLines(ctx, categoryEntry.category, categoryEntry.readings);
    const halos = new SafeStrokeBatch(graphic);
    for (const line of lines) {
      for (const [y1, y2] of contrast.alongY(line.color, line.x, line.top, line.bottom)) {
        halos.addLine(line.x, y1, line.x, y2, {
          color: contrast.haloColor(line.color),
          width: line.width + 2 * HALO_OVERHANG / ctx.axisStretch.x,
        });
      }
    }
    halos.flush();
    // Un pixel d'écran au moins : sur un graphe très réduit (beaucoup de
    // lignes), l'épaisseur du trait passe sous le pixel et il disparaîtrait.
    for (const minimal of [true, false]) {
      const strokeBatch = new SafeStrokeBatch(graphic);
      for (const line of lines) {
        strokeBatch.addLine(line.x, line.top, line.x, line.bottom, {
          color: line.color,
          width: line.width,
          ...(minimal ? { pixelLine: true } : {}),
        });
      }
      strokeBatch.flush();
    }
  }
}
