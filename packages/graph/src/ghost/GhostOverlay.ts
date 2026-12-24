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

export const GHOST_COLOR = '#8A8A8A';
const GHOST_WIDTH_PX = 2;
const GHOST_DASH = [6, 4];
const GHOST_DASH_PERIOD_PX = GHOST_DASH[0] + GHOST_DASH[1];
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

/** État d'origine. `nextName` : état qui le suit directement, `null` après une fin ou un arrêt. */
interface GhostState {
  name: string;
  fromMs: number;
  toMs: number;
  nextName: string | null;
}

/** Ce qu'une catégorie donne à dessiner, indépendamment de la vue. */
interface GhostTrack {
  categoryId: string;
  frieze: boolean;
  events: Array<{ name: string; ms: number }>;
  states: GhostState[];
}

const timeOf = (reading: IReading): number => new Date(reading.dateTime).getTime();

/** Relevés rangés par catégorie, comme ceux que le graphe dessine. */
function groupByCategory(readings: readonly IReading[], ctx: GraphContext): CategoryReadings[] {
  const sorted = readings
    .filter((reading) => Number.isFinite(timeOf(reading)))
    .sort((a, b) => timeOf(a) - timeOf(b));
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

/** Catégories dessinées en traits ou en frise ; les autres modes n'ont pas de tracé d'origine. */
function buildTracks(readings: readonly IReading[], ctx: GraphContext): GhostTrack[] {
  const tracks: GhostTrack[] = [];
  for (const { category, readings: own } of groupByCategory(readings, ctx)) {
    const mode = ctx.getEffectiveDisplayMode(category);
    const frieze = mode === DisplayModeEnum.Frieze;
    if (!isCategoryVisible(category) || (!frieze && mode !== DisplayModeEnum.Normal)) continue;
    const endName = getStateEndObservableName(category);
    const track: GhostTrack = { categoryId: category.id, frieze, events: [], states: [] };
    if (category.action === ProtocolItemActionEnum.Discrete) {
      track.events = own
        .filter((reading) => !isStateEndReading(reading, endName))
        .map((reading) => ({ name: reading.name ?? '', ms: timeOf(reading) }));
    } else {
      for (const { from, to } of iterContinuousDataPairs(own, { endObservableName: endName })) {
        const followed = to.type === ReadingTypeEnum.DATA && !isStateEndReading(to, endName);
        track.states.push({
          name: from.name ?? '',
          fromMs: timeOf(from),
          toMs: timeOf(to),
          nextName: followed ? to.name ?? '' : null,
        });
      }
    }
    tracks.push(track);
  }
  return tracks;
}

function sameShapes(a: GhostShapes, b: GhostShapes): boolean {
  return a.lines.length === b.lines.length && a.circles.length === b.circles.length
    && a.lines.every((line, i) => {
      const other = b.lines[i]!;
      return line.x1 === other.x1 && line.y1 === other.y1 && line.x2 === other.x2
        && line.y2 === other.y2 && line.dashed === other.dashed;
    })
    && a.circles.every(({ x, y }, i) => x === b.circles[i]!.x && y === b.circles[i]!.y);
}

/**
 * Tracé « Avant ajustement » : les relevés d'origine en pointillé, par-dessus
 * le graphe. Calque écran, jamais exporté.
 */
export class GhostOverlay {
  readonly container: Container;
  private readonly graphics: Graphics;
  private readings: IReading[] | null = null;
  private tracks: GhostTrack[] = [];
  private shapes: GhostShapes = { lines: [], circles: [] };
  /** `GraphToolHost.getRevision` à la dernière projection. */
  private projectedRevision: number | null = null;

  constructor(private readonly host: GraphToolHost) {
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

  /** Après un dessin de scène. */
  public sync(): void {
    const ctx = this.readings ? this.host.getContext() : null;
    this.tracks = ctx && this.readings ? buildTracks(this.readings, ctx) : [];
    this.project();
  }

  /** Après une reprojection. */
  public syncPositions(): void {
    if (this.projectedRevision !== this.host.getRevision()) this.project();
  }

  /** Formes de la dernière passe, en pixels écran. */
  public getShapes(): Readonly<GhostShapes> {
    return this.shapes;
  }

  public destroy(): void {
    this.readings = null;
    this.tracks = [];
    this.container.destroy({ children: true });
  }

  private project(): void {
    this.projectedRevision = this.host.getRevision();
    const shapes = this.computeShapes();
    if (sameShapes(shapes, this.shapes)) return;
    this.shapes = shapes;
    this.draw();
    this.host.requestRender();
  }

  /** Formes visibles seulement : ce qui est hors de la période affichée ou du canevas est ignoré. */
  private computeShapes(): GhostShapes {
    const shapes: GhostShapes = { lines: [], circles: [] };
    const plot = this.tracks.length ? this.host.getPlotRect() : null;
    const area = plot && this.host.getPlotArea();
    if (!plot || !area) return shapes;

    const isShown = (x: number | null): x is number => x !== null && x >= area.left && x <= area.right;
    const inY = (y: number) => y >= plot.top && y <= plot.bottom;

    const horizontal = (x1: number, x2: number, y: number): void => {
      if (!inY(y)) return;
      let left = Math.max(x1, plot.left);
      // Hors du canevas, on saute des tirets entiers : ils ne glissent pas avec la vue.
      if (left < area.left) left += Math.floor((area.left - left) / GHOST_DASH_PERIOD_PX) * GHOST_DASH_PERIOD_PX;
      const right = Math.min(x2, area.right);
      if (right > left) shapes.lines.push({ x1: left, y1: y, x2: right, y2: y, dashed: true });
    };
    const vertical = (x: number, y1: number, y2: number, dashed: boolean): void => {
      const top = Math.max(Math.min(y1, y2), plot.top);
      const bottom = Math.min(Math.max(y1, y2), plot.bottom);
      if (bottom > top) shapes.lines.push({ x1: x, y1: top, x2: x, y2: bottom, dashed });
    };

    for (const { categoryId, frieze, events, states } of this.tracks) {
      for (const { name, ms } of events) {
        const x = this.host.timeToX(ms);
        if (!isShown(x)) continue;
        const anchor = this.host.getRowAnchor(categoryId, frieze ? null : name);
        if (anchor && inY(anchor.y)) shapes.circles.push({ x, y: anchor.y });
      }

      const changes = new Set<number>();
      for (const { name, fromMs, toMs, nextName } of states) {
        const x1 = this.host.timeToX(fromMs);
        const x2 = this.host.timeToX(toMs);
        if (x1 === null || x2 === null || x2 < area.left || x1 > area.right) continue;
        const anchor = this.host.getRowAnchor(categoryId, frieze ? null : name);
        if (!anchor) continue;
        horizontal(x1, x2, frieze ? anchor.top : anchor.y);
        if (frieze) {
          // Un trait à chaque changement, une seule fois.
          for (const x of [x1, x2]) {
            if (!isShown(x) || changes.has(x)) continue;
            changes.add(x);
            vertical(x, anchor.top, anchor.top + GHOST_TICK_PX, false);
          }
          continue;
        }
        const next = nextName !== null && isShown(x2) ? this.host.getRowAnchor(categoryId, nextName) : null;
        if (next) vertical(x2, anchor.y, next.y, true);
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
