import { Application, Container } from 'pixi.js';
import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  isCategoryVisible,
  resolveGraphColor,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import type { LayerPrepareOptions } from '../engine/types';
import { toDrawErrorMessage } from '../engine/types';
import type { CategoryReadingsEntry } from '../engine/GraphContext';
import { CategoryGraphicsStore } from '../engine/CategoryGraphicsStore';
import type { PatternTextureStore } from '../gpu/PatternTextureStore';
import { BaseLayer } from './Layer';
import { LayerDoubleBuffer } from './LayerDoubleBuffer';
import {
  getContinuousSegmentStartIndices,
  getStateEndObservableName,
  isStateEndReading,
  shouldSkipInContinuousDraw,
} from '../utils/continuous-segments.utils';
import {
  isFinitePoint,
  safeEllipse,
  SafeStrokeBatch,
} from '../utils/safe-graphics.utils';
import { clipXSpan, isXVisible } from '../utils/visible-x-bounds.utils';
import { BackgroundContrast, HALO_OVERHANG } from '../utils/background-contrast.utils';
import { drawPoints, type SeriesPoint } from '../utils/draw-points.utils';

/** Traits de liaison entre deux états. */
const CONNECTOR_COLOR = '#808080';
/** Épaisseur d'un état sans réglage. */
const DEFAULT_LINE_WIDTH = 2;

export class SeriesLayer extends BaseLayer {
  readonly container: Container;
  private readonly doubleBuffer: LayerDoubleBuffer;
  private readonly graphicsStore: CategoryGraphicsStore;

  constructor(
    app: Application,
    patternStore: PatternTextureStore,
  ) {
    super('series');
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
      if (ctx.getEffectiveDisplayMode(categoryEntry.category) !== DisplayModeEnum.Normal) {
        this.graphicsStore.clearCategoryGraphic(categoryEntry.category.id);
      }
    }

    const contrast = new BackgroundContrast(ctx);
    for (const categoryEntry of this.getNormalCategories(ctx)) {
      try {
        this.drawCategoryNormal(categoryEntry, ctx, bounds.topRight.x, contrast);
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
    this.drawCategoryNormal(entry, ctx, bounds.topRight.x, new BackgroundContrast(ctx));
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

  private getNormalCategories(ctx: GraphContext): CategoryReadingsEntry[] {
    return ctx.readingsPerCategory.filter(
      (entry) =>
        isCategoryVisible(entry.category) &&
        ctx.getEffectiveDisplayMode(entry.category) === DisplayModeEnum.Normal,
    );
  }

  private drawCategoryNormal(
    categoryEntry: CategoryReadingsEntry,
    ctx: GraphContext,
    axisEndX: number,
    contrast: BackgroundContrast,
  ): void {
    const category = categoryEntry.category;
    const readings = categoryEntry.readings;
    const graphic = this.graphicsStore.getOrCreateGraphic(category);
    this.graphicsStore.clearTilingSpritesForCategory(category);

    const isDiscrete = category.action === ProtocolItemActionEnum.Discrete;

    const visibleX = ctx.getVisibleXBounds();

    if (isDiscrete) {
      graphic.clear();
      const points: SeriesPoint[] = [];
      for (const reading of readings) {
        if (reading.type === ReadingTypeEnum.DATA) {
          const x = ctx.getDateTimePos(reading.dateTime);
          const y = ctx.getYPos(category.id, reading.name || '');
          if (y < 0 || !isFinitePoint(x, y) || !isXVisible(x, visibleX)) {
            continue;
          }
          const prefs = ctx.getObservablePreferences(category, reading.name || '');
          points.push({ x, y, color: resolveGraphColor(prefs), diameter: prefs?.strokeWidth ?? 4 });
        }
      }
      drawPoints(graphic, points, contrast, ctx.axisStretch);
      return;
    }

    // Fin explicite d'un état : sans observable de fin, `endObservableName`
    // est null et le tracé est exactement l'historique.
    const endObservableName = getStateEndObservableName(category);
    const firstDataIndex = readings.findIndex(
      (reading) =>
        reading.type === ReadingTypeEnum.DATA &&
        !isStateEndReading(reading, endObservableName),
    );
    const firstDataReading = firstDataIndex >= 0 ? readings[firstDataIndex] : undefined;
    if (!firstDataReading) {
      return;
    }

    const startY = ctx.getYPos(category.id, firstDataReading.name || '');
    if (startY < 0) {
      return;
    }

    const start = {
      x: ctx.getDateTimePos(firstDataReading.dateTime),
      y: startY,
    };

    const last = { x: start.x, y: start.y };
    const newSegmentIndices = new Set(
      getContinuousSegmentStartIndices(readings).filter((idx) => idx > 0),
    );

    graphic.clear();

    type HorizontalSegment = {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
      width: number;
    };
    type VerticalSegment = { x1: number; y1: number; x2: number; y2: number };
    const horizontals: HorizontalSegment[] = [];
    const verticals: VerticalSegment[] = [];

    // Après un relevé de fin : rien n'est tracé jusqu'au relevé suivant de la
    // catégorie, qui reprend sans trait vertical.
    let afterStateEnd = false;

    for (let i = endObservableName ? firstDataIndex + 1 : 1; i < readings.length; i++) {
      const reading = readings[i];
      if (!reading) {
        throw new Error('No reading found');
      }

      const previousReading = readings[i - 1];

      if (shouldSkipInContinuousDraw(reading, previousReading)) {
        continue;
      }

      const isStateEnd = isStateEndReading(reading, endObservableName);
      if (isStateEnd && newSegmentIndices.has(i)) {
        // Fin juste après un STOP : l'état est déjà terminé, rien à tracer.
        afterStateEnd = true;
        continue;
      }
      if (afterStateEnd) {
        if (reading.type !== ReadingTypeEnum.DATA || isStateEnd) {
          continue;
        }
        const yPos = ctx.getYPos(category.id, reading.name || '');
        let xPos = ctx.getDateTimePos(reading.dateTime);
        if (yPos < 0 || !Number.isFinite(xPos)) {
          continue;
        }
        if (xPos < last.x) {
          xPos = last.x;
        }
        if (xPos > axisEndX) {
          xPos = axisEndX;
        }
        last.x = xPos;
        last.y = yPos;
        afterStateEnd = false;
        continue;
      }

      if (reading.type === ReadingTypeEnum.DATA && newSegmentIndices.has(i) && !isStateEnd) {
        const yPos = ctx.getYPos(category.id, reading.name || '');
        if (yPos < 0) {
          continue;
        }

        let xPos = ctx.getDateTimePos(reading.dateTime);
        if (!Number.isFinite(xPos)) {
          continue;
        }
        // Collapsed or non-monotone timestamps: keep exact X (pure vertical).
        if (xPos < last.x) {
          xPos = last.x;
        }
        if (xPos > axisEndX) {
          xPos = axisEndX;
        }

        last.x = xPos;
        last.y = yPos;
        continue;
      }

      // Un relevé de fin termine le trait horizontal sans trait vertical.
      const yPos =
        reading.type === ReadingTypeEnum.STOP || isStateEnd
          ? -1
          : ctx.getYPos(category.id, reading.name || '');
      if (isStateEnd) {
        afterStateEnd = true;
      }

      let xPos = ctx.getDateTimePos(reading.dateTime);
      if (!Number.isFinite(xPos)) {
        continue;
      }
      if (xPos < last.x) {
        xPos = last.x;
      }
      if (xPos > axisEndX) {
        xPos = axisEndX;
      }

      const previousDataName =
        previousReading?.type === ReadingTypeEnum.DATA
          ? previousReading.name
          : firstDataReading.name || '';
      const horizontalPrefs = ctx.getObservablePreferences(
        category,
        previousDataName || firstDataReading.name || '',
      );
      const horizontalColor = resolveGraphColor(horizontalPrefs);
      const horizontalStrokeWidth = horizontalPrefs?.strokeWidth ?? DEFAULT_LINE_WIDTH;

      horizontals.push({
        x1: last.x,
        y1: last.y,
        x2: xPos,
        y2: last.y,
        color: horizontalColor,
        width: horizontalStrokeWidth,
      });

      if (yPos >= 0) {
        verticals.push({ x1: xPos, y1: last.y, x2: xPos, y2: yPos });
      }

      last.x = xPos;
      if (yPos >= 0) {
        last.y = yPos;
      }
    }

    const horizontalGroups = new Map<string, HorizontalSegment[]>();
    for (const segment of horizontals) {
      const key = `${segment.color}|${segment.width}`;
      const group = horizontalGroups.get(key);
      if (group) {
        group.push(segment);
      } else {
        horizontalGroups.set(key, [segment]);
      }
    }

    const strokeBatch = new SafeStrokeBatch(graphic);
    // Hauteur réduite par un hôte : un trait s'amincit avec elle, sans passer sous
    // l'épaisseur ordinaire (ni sous la sienne), sinon sa couleur ne se verrait plus.
    const { hostScale = 1 } = ctx.axisStretch;
    const thickness = (width: number) => Math.max(width, Math.min(width, DEFAULT_LINE_WIDTH) / hostScale);
    const verticalStyle = { color: CONNECTOR_COLOR, width: 1 / ctx.axisStretch.x };

    // Liserés d'abord, sous tous les tracés de la catégorie.
    for (const segment of horizontals) {
      const span = clipXSpan(segment.x1, segment.x2, visibleX);
      if (!span) continue;
      for (const [x1, x2] of contrast.alongX(segment.color, segment.y1, span.x1, span.x2)) {
        strokeBatch.addLine(x1, segment.y1, x2, segment.y1, {
          color: contrast.haloColor(segment.color),
          width: thickness(segment.width) + 2 * HALO_OVERHANG / hostScale,
        });
      }
    }
    for (const segment of verticals) {
      if (!isXVisible(segment.x1, visibleX)) continue;
      for (const [y1, y2] of contrast.alongY(CONNECTOR_COLOR, segment.x1, segment.y1, segment.y2)) {
        // Liaison d'un pixel : liseré réduit de moitié, pour qu'elle reste plus discrète que les états.
        strokeBatch.addLine(segment.x1, y1, segment.x1, y2, {
          color: contrast.haloColor(CONNECTOR_COLOR),
          width: (1 + HALO_OVERHANG) / ctx.axisStretch.x,
        });
      }
    }
    strokeBatch.flush();

    for (const segments of horizontalGroups.values()) {
      for (const segment of segments) {
        // Plage visible active : segments hors plage ignorés, les autres
        // tronqués aux bornes (sans plage, segment inchangé).
        const span = clipXSpan(segment.x1, segment.x2, visibleX);
        if (!span) {
          continue;
        }
        strokeBatch.addLine(span.x1, segment.y1, span.x2, segment.y2, {
          color: segment.color,
          width: thickness(segment.width),
        });
      }
      strokeBatch.flush();
    }

    for (const segment of verticals) {
      if (!isXVisible(segment.x1, visibleX)) {
        continue;
      }
      strokeBatch.addLine(segment.x1, segment.y1, segment.x2, segment.y2, verticalStyle);
    }
    strokeBatch.flush();
  }
}
