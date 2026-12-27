import { Application, Container } from 'pixi.js';
import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  isCategoryVisible,
  normalizeProtocolItemAction,
  resolveGraphColor,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import type { LayerPrepareOptions } from '../engine/types';
import { toDrawErrorMessage } from '../engine/types';
import { CategoryGraphicsStore } from '../engine/CategoryGraphicsStore';
import type { PatternTextureStore } from '../gpu/PatternTextureStore';
import { BaseLayer } from './Layer';
import { LayerDoubleBuffer } from './LayerDoubleBuffer';
import type { CategoryReadingsEntry } from '../engine/GraphContext';
import {
  getBackgroundZoneForCategory,
  sortBackgroundsForDrawing,
} from '../utils/background-zone.utils';
import {
  getStateEndObservableName,
  iterContinuousDataPairs,
} from '../utils/continuous-segments.utils';
import { safeRectBatch } from '../utils/safe-graphics.utils';
import { clipXSpan } from '../utils/visible-x-bounds.utils';

export class BackgroundLayer extends BaseLayer {
  readonly container: Container;
  private readonly doubleBuffer: LayerDoubleBuffer;
  private readonly graphicsStore: CategoryGraphicsStore;

  constructor(
    app: Application,
    patternStore: PatternTextureStore,
  ) {
    super('background');
    this.doubleBuffer = new LayerDoubleBuffer();
    this.container = this.doubleBuffer.root;
    this.graphicsStore = new CategoryGraphicsStore(app, this.doubleBuffer.paintBuffer, patternStore);
  }

  prepare(ctx: GraphContext, options?: LayerPrepareOptions): void {
    const bounds = ctx.getAxisBounds();
    if (!bounds) {
      return;
    }

    this.graphicsStore.beginPaintCycle(this.doubleBuffer.paintBuffer, () =>
      this.doubleBuffer.clearPaintBuffer(),
    );

    const { bottomLeft, topRight } = bounds;
    const fullZoneTopY = topRight.y;
    const fullZoneBottomY = bottomLeft.y;

    for (const categoryEntry of ctx.readingsPerCategory) {
      if (ctx.getEffectiveDisplayMode(categoryEntry.category) !== DisplayModeEnum.Background) {
        this.graphicsStore.clearCategoryGraphic(categoryEntry.category.id);
      }
    }

    for (const categoryEntry of this.getBackgroundCategories(ctx)) {
      try {
        this.drawCategoryBackground(categoryEntry, ctx, fullZoneTopY, fullZoneBottomY, options);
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

  redrawCategory(categoryId: string, ctx: GraphContext): void {
    this.graphicsStore.setContainer(this.doubleBuffer.displayBuffer);
    const entry = ctx.readingsPerCategory.find((r) => r.category.id === categoryId);
    if (!entry) {
      return;
    }
    const bounds = ctx.getAxisBounds();
    if (!bounds) {
      return;
    }
    this.drawCategoryBackground(
      entry,
      ctx,
      bounds.topRight.y,
      bounds.bottomLeft.y,
    );
  }

  clearCategory(categoryId: string): void {
    this.graphicsStore.clearCategoryGraphic(categoryId);
  }

  pruneStaleCategories(activeCategoryIds: Set<string>): void {
    this.graphicsStore.pruneStaleCategoryGraphics(activeCategoryIds);
  }

  hasPatternSprites(): boolean {
    return this.graphicsStore.hasPatternSprites();
  }

  clearPatternSprites(): void {
    this.graphicsStore.clearAllPatternSprites();
  }

  clearAll(): void {
    this.graphicsStore.clearAll();
  }

  private getBackgroundCategories(ctx: GraphContext): CategoryReadingsEntry[] {
    const entries = ctx.readingsPerCategory.filter(
      (entry) =>
        isCategoryVisible(entry.category) &&
        ctx.getEffectiveDisplayMode(entry.category) === DisplayModeEnum.Background,
    );
    // Du plus large au plus étroit : tout le graphe, groupes, catégories.
    return sortBackgroundsForDrawing(entries);
  }

  private drawCategoryBackground(
    categoryEntry: CategoryReadingsEntry,
    ctx: GraphContext,
    fullZoneTopY: number,
    fullZoneBottomY: number,
    options?: LayerPrepareOptions,
  ): void {
    const category = categoryEntry.category;
    const readings = categoryEntry.readings;
    const graphic = this.graphicsStore.getOrCreateGraphic(category);

    if (normalizeProtocolItemAction(category.action) === ProtocolItemActionEnum.Discrete) {
      return;
    }

    if (readings.length === 0) {
      return;
    }

    const backgroundZone = getBackgroundZoneForCategory(
      ctx,
      category,
      fullZoneTopY,
      fullZoneBottomY,
      { surround: true },
    );
    const zoneTopY = backgroundZone.topY;
    const zoneHeight = backgroundZone.height;
    if (zoneHeight <= 0) {
      graphic.clear();
      this.graphicsStore.clearTilingSpritesForCategory(category);
      const supportId = category.graphPreferences?.supportCategoryId;
      options?.onCategoryError?.({
        layerId: this.id,
        categoryId: category.id,
        categoryName: category.name,
        message: supportId
          ? `Background skipped: no Y band for support ${supportId} (zoneHeight=${zoneHeight})`
          : `Background skipped: zoneHeight=${zoneHeight}`,
      });
      return;
    }

    graphic.clear();
    this.graphicsStore.clearTilingSpritesForCategory(category);

    const visibleX = ctx.getVisibleXBounds();
    // Zones pleines regroupées par couleur : un remplissage par couleur au
    // lieu d'un par état (les zones d'une catégorie ne se recouvrent pas).
    const solidRectsByColor = new Map<string, number[]>();
    const endObservableName = getStateEndObservableName(category);
    for (const { from, to } of iterContinuousDataPairs(readings, { endObservableName })) {
      const rawStartX = ctx.getDateTimePos(from.dateTime);
      const rawEndX = ctx.getDateTimePos(to.dateTime);
      if (rawEndX - rawStartX <= 0) {
        continue;
      }
      const span = clipXSpan(rawStartX, rawEndX, visibleX);
      if (!span) {
        continue;
      }
      const startX = span.x1;
      const endX = span.x2;
      const zoneWidth = endX - startX;

      if (zoneWidth <= 0) {
        continue;
      }

      const prefs = ctx.getObservablePreferences(category, from.name || '');
      const color = resolveGraphColor(prefs);
      const pattern =
        prefs?.backgroundPattern ??
        category.graphPreferences?.backgroundPattern ??
        BackgroundPatternEnum.Solid;

      if (pattern === BackgroundPatternEnum.Solid) {
        let rects = solidRectsByColor.get(color);
        if (!rects) {
          rects = [];
          solidRectsByColor.set(color, rects);
        }
        rects.push(startX, zoneTopY, zoneWidth, zoneHeight);
      } else {
        const tilingSprite = this.graphicsStore.createTilingPatternSprite(
          pattern,
          color,
          startX,
          zoneTopY,
          zoneWidth,
          zoneHeight,
        );
        if (tilingSprite) {
          this.graphicsStore.addTilingSpriteBehindGraphics(category, tilingSprite, pattern, color);
        }
      }
    }
    for (const [color, rects] of solidRectsByColor) {
      safeRectBatch(graphic, rects, { fill: { color, alpha: 0.2 } });
    }
  }
}
