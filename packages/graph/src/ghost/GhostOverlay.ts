import { Container, Graphics } from 'pixi.js';
import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  isCategoryVisible,
  type IReading,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import type { GraphToolHost } from '../interaction/types';
import type { ProtocolItem } from '../utils/protocol.utils';
import {
  buildOpenStateEndReading,
  extractSessionBoundaryReadings,
  getStateEndObservableName,
  isStateEndReading,
  iterContinuousDataPairs,
  mergeContinuousCategoryReadings,
} from '../utils/continuous-segments.utils';
import { computeDashedLineOps } from '../utils/dashed-line.utils';
import { clipXSpan, isXVisible } from '../utils/visible-x-bounds.utils';

export const GHOST_COLOR = '#8A8A8A';
const GHOST_WIDTH_PX = 2;
const GHOST_DASH = [6, 4];
const GHOST_CIRCLE_RADIUS_PX = 6;
const GHOST_CIRCLE_DASHES = 8;
const GHOST_TICK_PX = 7;

export interface GhostLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dashed: boolean;
}

export interface GhostShapes {
  lines: GhostLine[];
  /** Cercles en pointillé des événements. */
  circles: Array<{ x: number; y: number }>;
}

interface CategoryReadings {
  category: ProtocolItem;
  readings: IReading[];
}

/** Relevés rangés par catégorie, comme ceux que le graphe dessine. */
function groupByCategory(readings: readonly IReading[], ctx: GraphContext): CategoryReadings[] {
  const sorted = readings
    .filter((reading) => Number.isFinite(new Date(reading.dateTime).getTime()))
    .sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime());
  const groups: CategoryReadings[] = ctx.readingsPerCategory.map(({ category }) => ({
    category,
    readings: [],
  }));
  for (const reading of sorted) {
    if (reading.type !== ReadingTypeEnum.DATA) continue;
    groups
      .find((group) => group.category.children?.some((child) => child.name === reading.name))
      ?.readings.push(reading);
  }
  const boundaries = extractSessionBoundaryReadings(sorted);
  const openEnd = buildOpenStateEndReading(sorted, ctx.graphRenderOptions.drawOpenStates);
  if (openEnd) boundaries.push(openEnd);
  for (const group of groups) {
    const { action } = group.category;
    if (action && action !== ProtocolItemActionEnum.Continuous) continue;
    group.readings = mergeContinuousCategoryReadings(
      group.readings,
      boundaries,
      getStateEndObservableName(group.category),
    );
  }
  return groups;
}

/**
 * Tracé « Avant ajustement » : les relevés d'origine en pointillé, par-dessus
 * le graphe. Calque écran, jamais exporté.
 */
export class GhostOverlay {
  readonly container: Container;
  private readonly graphics: Graphics;
  private readings: IReading[] | null = null;
  private groups: CategoryReadings[] = [];
  private shapes: GhostShapes = { lines: [], circles: [] };
  private signature = JSON.stringify(this.shapes);

  constructor(protected readonly host: GraphToolHost) {
    this.container = new Container();
    this.container.eventMode = 'none';
    this.graphics = new Graphics();
    this.container.addChild(this.graphics);
  }

  /** `null` : rien à montrer. */
  public setReadings(readings: IReading[] | null): void {
    this.readings = readings;
    this.sync();
  }

  public sync(): void {
    const ctx = this.readings ? this.host.getContext() : null;
    this.groups = ctx && this.readings ? groupByCategory(this.readings, ctx) : [];
    this.render(ctx);
  }

  public syncPositions(): void {
    this.render(this.readings ? this.host.getContext() : null);
  }

  /** Formes de la dernière passe, en pixels écran. */
  public getShapes(): Readonly<GhostShapes> {
    return this.shapes;
  }

  public destroy(): void {
    this.readings = null;
    this.groups = [];
    this.container.destroy({ children: true });
  }

  private render(ctx: GraphContext | null): void {
    this.shapes = ctx ? this.computeShapes(ctx) : { lines: [], circles: [] };
    const signature = JSON.stringify(this.shapes);
    if (signature === this.signature) return;
    this.signature = signature;
    this.draw();
    this.host.requestRender();
  }

  private computeShapes(ctx: GraphContext): GhostShapes {
    const shapes: GhostShapes = { lines: [], circles: [] };
    const plot = this.host.getRowLayout()?.plot;
    if (!plot) return shapes;
    const visible = ctx.getVisibleXBounds();

    const inX = (x: number) => x >= plot.left && x <= plot.right;
    const inY = (y: number) => y >= plot.top && y <= plot.bottom;

    /** Abscisse écran d'un relevé, `null` hors de la plage visible. */
    const xOf = (reading: IReading): number | null => {
      if (!isXVisible(ctx.getDateTimePos(reading.dateTime), visible)) return null;
      const x = this.host.timeToX(new Date(reading.dateTime).getTime());
      return x !== null && inX(x) ? x : null;
    };

    const horizontal = (from: IReading, to: IReading, y: number): void => {
      const x1 = this.host.timeToX(new Date(from.dateTime).getTime());
      const x2 = this.host.timeToX(new Date(to.dateTime).getTime());
      const w1 = ctx.getDateTimePos(from.dateTime);
      const w2 = ctx.getDateTimePos(to.dateTime);
      if (x1 === null || x2 === null || w2 <= w1 || !inY(y)) return;
      const span = clipXSpan(w1, w2, visible);
      if (!span) return;
      // L'axe du temps est linéaire : la découpe monde se reporte à l'écran.
      const screen = (world: number) => x1 + (x2 - x1) * (world - w1) / (w2 - w1);
      const left = Math.max(screen(span.x1), plot.left);
      const right = Math.min(screen(span.x2), plot.right);
      if (right > left) shapes.lines.push({ x1: left, y1: y, x2: right, y2: y, dashed: true });
    };

    const vertical = (x: number, y1: number, y2: number, dashed: boolean): void => {
      const top = Math.max(Math.min(y1, y2), plot.top);
      const bottom = Math.min(Math.max(y1, y2), plot.bottom);
      if (bottom > top) shapes.lines.push({ x1: x, y1: top, x2: x, y2: bottom, dashed });
    };

    for (const { category, readings } of this.groups) {
      if (!isCategoryVisible(category)) continue;
      const mode = ctx.getEffectiveDisplayMode(category);
      const frieze = mode === DisplayModeEnum.Frieze;
      if (!frieze && mode !== DisplayModeEnum.Normal) continue;
      const endName = getStateEndObservableName(category);

      if (category.action === ProtocolItemActionEnum.Discrete) {
        for (const reading of readings) {
          if (isStateEndReading(reading, endName)) continue;
          const x = xOf(reading);
          const anchor = this.host.getRowAnchor(category.id, frieze ? null : reading.name);
          if (x !== null && anchor && inY(anchor.y)) shapes.circles.push({ x, y: anchor.y });
        }
        continue;
      }

      const pairs = iterContinuousDataPairs(readings, { endObservableName: endName });
      if (frieze) {
        const anchor = this.host.getRowAnchor(category.id);
        if (!anchor) continue;
        const changes = new Set<number>();
        for (const { from, to } of pairs) {
          horizontal(from, to, anchor.top);
          for (const reading of [from, to]) {
            const x = xOf(reading);
            if (x !== null) changes.add(x);
          }
        }
        for (const x of changes) vertical(x, anchor.top, anchor.top + GHOST_TICK_PX, false);
        continue;
      }

      for (const { from, to } of pairs) {
        const anchor = this.host.getRowAnchor(category.id, from.name);
        if (!anchor) continue;
        horizontal(from, to, anchor.y);
        // Trait vertical vers l'état suivant ; rien après une fin ou un arrêt.
        if (to.type !== ReadingTypeEnum.DATA || isStateEndReading(to, endName)) continue;
        const next = this.host.getRowAnchor(category.id, to.name);
        const x = xOf(to);
        if (next && x !== null) vertical(x, anchor.y, next.y, true);
      }
    }
    return shapes;
  }

  private draw(): void {
    const { graphics } = this;
    const { lines, circles } = this.shapes;
    graphics.clear();
    if (!lines.length && !circles.length) return;
    for (const line of lines) {
      if (!line.dashed) {
        graphics.moveTo(line.x1, line.y1).lineTo(line.x2, line.y2);
        continue;
      }
      for (const op of computeDashedLineOps(line.x1, line.y1, line.x2, line.y2, GHOST_DASH)) {
        if (op.type === 'move') graphics.moveTo(op.x, op.y);
        else graphics.lineTo(op.x, op.y);
      }
    }
    const step = (2 * Math.PI) / GHOST_CIRCLE_DASHES;
    for (const { x, y } of circles) {
      for (let i = 0; i < GHOST_CIRCLE_DASHES; i++) {
        const start = i * step;
        graphics
          .moveTo(x + GHOST_CIRCLE_RADIUS_PX * Math.cos(start), y + GHOST_CIRCLE_RADIUS_PX * Math.sin(start))
          .arc(x, y, GHOST_CIRCLE_RADIUS_PX, start, start + step * 0.6);
      }
    }
    graphics.stroke({ color: GHOST_COLOR, width: GHOST_WIDTH_PX });
  }
}
