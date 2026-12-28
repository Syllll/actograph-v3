import { Application, Container } from 'pixi.js';
import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  ProtocolItemActionEnum,
  isCategoryVisible,
  normalizeProtocolItemAction,
} from '@actograph/core';
import type { CategoryReadingsEntry, GraphContext } from '../engine/GraphContext';
import type { LayerPrepareOptions } from '../engine/types';
import { toDrawErrorMessage } from '../engine/types';
import { CategoryGraphicsStore } from '../engine/CategoryGraphicsStore';
import type { PatternTextureStore } from '../gpu/PatternTextureStore';
import { BaseLayer } from './Layer';
import { LayerDoubleBuffer } from './LayerDoubleBuffer';
import { getBackgroundBands, getStateSpans, type BackgroundBand } from '../utils/background-contrast.utils';
import { safeRectBatch } from '../utils/safe-graphics.utils';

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

    for (const categoryEntry of ctx.readingsPerCategory) {
      if (ctx.getEffectiveDisplayMode(categoryEntry.category) !== DisplayModeEnum.Background) {
        this.graphicsStore.clearCategoryGraphic(categoryEntry.category.id);
      }
    }

    const reportError = ({ category }: CategoryReadingsEntry, error: unknown) =>
      options?.onCategoryError?.({
        layerId: this.id,
        categoryId: category.id,
        categoryName: category.name,
        message: toDrawErrorMessage(error),
      });
    const bands = getBackgroundBands(ctx, reportError);
    for (const band of bands) {
      try {
        this.drawBand(band, ctx, options);
      } catch (error) {
        reportError(band.entry, error);
      }
    }
    for (const entry of ctx.readingsPerCategory) {
      try {
        this.drawFriezeSheet(entry, ctx, bands);
      } catch (error) {
        reportError(entry, error);
      }
    }
  }

  commit(): void {
    this.doubleBuffer.swap();
    this.graphicsStore.finalizeCommit();
    this.doubleBuffer.clearBack();
    this.graphicsStore.setContainer(this.doubleBuffer.paintBuffer);
  }

  /** Les arrière-plans d'une même bande dépendent les uns des autres : tout est redessiné. */
  redrawCategory(_categoryId: string, ctx: GraphContext): void {
    this.prepare(ctx);
    this.commit();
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

  private drawBand({ entry, zone, spans }: BackgroundBand, ctx: GraphContext, options?: LayerPrepareOptions): void {
    const { category, readings } = entry;
    const graphic = this.graphicsStore.getOrCreateGraphic(category);

    if (normalizeProtocolItemAction(category.action) === ProtocolItemActionEnum.Discrete) {
      return;
    }

    if (readings.length === 0) {
      return;
    }

    if (zone.height <= 0) {
      const supportId = category.graphPreferences?.supportCategoryId;
      options?.onCategoryError?.({
        layerId: this.id,
        categoryId: category.id,
        categoryName: category.name,
        message: supportId
          ? `Background skipped: no Y band for support ${supportId} (zoneHeight=${zone.height})`
          : `Background skipped: zoneHeight=${zone.height}`,
      });
      return;
    }

    // Zones pleines regroupées par couleur : un remplissage par couleur au
    // lieu d'un par état (les zones d'une catégorie ne se recouvrent pas).
    const solidRects = new Map<string, { fill: { color: string; alpha: number }; rects: number[] }>();
    for (const { x1, x2, color, pattern, alpha } of spans) {
      if (pattern === BackgroundPatternEnum.Solid) {
        const key = `${color}|${alpha}`;
        let group = solidRects.get(key);
        if (!group) {
          group = { fill: { color, alpha }, rects: [] };
          solidRects.set(key, group);
        }
        group.rects.push(x1, zone.topY, x2 - x1, zone.height);
      } else {
        const tilingSprite = this.graphicsStore.createTilingPatternSprite(
          pattern, color, x1, zone.topY, x2 - x1, zone.height,
        );
        if (tilingSprite) {
          // Un motif garde son dessin quand un hôte réduit la hauteur.
          const { hostScale } = ctx.axisStretch;
          if (hostScale) tilingSprite.tileScale.y /= hostScale;
          this.graphicsStore.addTilingSpriteBehindGraphics(category, tilingSprite, pattern, color);
        }
      }
    }
    for (const { fill, rects } of solidRects.values()) {
      safeRectBatch(graphic, rects, { fill });
    }
  }

  /**
   * Feuille blanche sous les états à motif d'une frise : un motif laisse voir
   * ce qu'il recouvre, et la frise comme son nom se perdraient dans le fond.
   */
  private drawFriezeSheet(
    entry: CategoryReadingsEntry,
    ctx: GraphContext,
    bands: readonly BackgroundBand[],
  ): void {
    const { category } = entry;
    if (!isCategoryVisible(category) || ctx.getEffectiveDisplayMode(category) !== DisplayModeEnum.Frieze) return;
    const frieze = ctx.getFriezeInfo(category.id);
    if (!frieze || !bands.some(({ zone }) =>
      zone.topY < frieze.endY + frieze.height && zone.topY + zone.height > frieze.endY)) return;
    const rects = getStateSpans(ctx, entry)
      .filter(({ pattern }) => pattern !== BackgroundPatternEnum.Solid)
      .flatMap(({ x1, x2 }) => [x1, frieze.endY, x2 - x1, frieze.height]);
    if (rects.length === 0) return;
    safeRectBatch(this.graphicsStore.getOrCreateGraphic(category), rects, { fill: { color: '#ffffff', alpha: 1 } });
  }
}
