import { resolveAnnotationShape, type AnnotationStyle, type CoveredRow, type ResolvedAnnotation } from '@actograph/core';
import {
  ANNOTATION_HIT_RADIUS_MOUSE_PX,
  ANNOTATION_HIT_RADIUS_TOUCH_PX,
  GRAB_STILL_MOUSE_PX,
  GRAB_STILL_TOUCH_PX,
  ZONE_MIN_VISIBLE_PX,
  ZONE_MIN_WIDTH_PX,
} from '../interaction/constants';
import { GrabGesture, type GrabGestureOptions } from '../interaction/GrabGesture';
import { needsHold } from '../interaction/hold-to-grab';
import { clamp, isInRect } from '../interaction/screen-geometry';
import type {
  AnnotationChangeEvent,
  AnnotationCreateEvent,
  AnnotationToolKind,
  GraphTool,
  GraphToolHost,
  ScreenRect,
  ToolPointer,
} from '../interaction/types';
import type { AnnotationHit, AnnotationOverlay } from './AnnotationOverlay';
import type { Point, ZoneEdges } from './annotation-layout';
import { categoriesBetween, moveRows, resizeRows, sameRows, type VerticalExtent } from './zone-rows';

/** Partie d'une annotation prise en main. */
interface PartDrag {
  kind: 'part';
  item: ResolvedAnnotation;
  part: AnnotationHit['part'];
  /** Bords d'une zone pris en main. */
  edges: ZoneEdges;
  /** Hauteur d'une zone telle qu'elle est affichée. */
  extent?: VerticalExtent;
  origin: ToolPointer;
  last: ToolPointer;
  /** Pointe d'une note. */
  tip?: Point;
  /** Décalage de la bulle ou de la flèche telle qu'elle est affichée. */
  offset?: { dx: number; dy: number };
  /** Ce que donnerait un relâchement, `null` si rien n'a changé. */
  patch: AnnotationChangeEvent['patch'] | null;
}

/** Zone en cours de tracé. */
interface ZoneDrag {
  kind: 'zone';
  startX: number;
  startY: number;
  /** Catégories traversées, ou hauteur libre d'une flèche. */
  height: ZoneHeight;
  last: ToolPointer;
  span: { atMs: number; toMs: number } | null;
}

type ZoneHeight = Pick<AnnotationCreateEvent, 'categoryId' | 'rows' | 'yRatio' | 'offset'>;

/** Curseur au-dessus des bords d'une zone. */
function edgeCursor({ x, y }: ZoneEdges): string {
  if (!y) return 'ew-resize';
  if (!x) return 'ns-resize';
  return (x === 'start') === (y === 'top') ? 'nwse-resize' : 'nesw-resize';
}

/**
 * Outil Annoter : poser une bulle ou une zone, ouvrir une annotation, déplacer
 * la bulle, la pointe, une zone par son texte, l'un de ses bords ou un coin. Émet `annotationTap`,
 * `annotationCreate` et `annotationChange` ; n'écrit rien lui-même.
 */
export class AnnotateTool implements GraphTool {
  readonly id = 'annotate' as const;

  private kind: AnnotationToolKind = 'note';
  /** Aspect des prochaines annotations. */
  private style: Partial<AnnotationStyle> = {};
  private dragging: PartDrag | ZoneDrag | null = null;
  /** Infobulle ouverte par le survol. */
  private openedId: string | null = null;
  private readonly gesture: GrabGesture<AnnotationHit | null>;

  constructor(
    private readonly host: GraphToolHost,
    private readonly overlay: AnnotationOverlay,
    options: GrabGestureOptions = {},
  ) {
    this.gesture = new GrabGesture<AnnotationHit | null>(host, {
      onGrab: (hit, origin) => this.take(hit, origin),
      onDrag: (pointer) => this.drag(pointer),
      onDrop: (pointer) => this.drop(pointer),
      onTap: (hit, down, pointer) => this.tap(hit, down, pointer),
      onCancel: (grabbed) => {
        // Sans prise en cours, l'aperçu d'un glisser déjà relâché reste en place.
        if (grabbed) this.clearDrag();
      },
    }, options);
  }

  public setKind(kind: AnnotationToolKind, style: Partial<AnnotationStyle> = {}): void {
    this.onPointerCancel();
    this.kind = kind;
    this.style = style;
  }

  /**
   * Les annotations ont été redonnées. Un glisser en cours continue si la
   * sienne n'a pas changé ; sinon il est abandonné, sans rien écrire.
   */
  public onItemsReplaced(): void {
    const drag = this.dragging;
    if (!drag) return;
    if (drag.kind === 'part'
      && JSON.stringify(this.overlay.getItem(drag.item.id)) !== JSON.stringify(drag.item)) {
      this.gesture.cancel();
      return;
    }
    this.drag(drag.last);
  }

  public activate(): void {}

  public deactivate(): void {
    this.gesture.cancel();
    this.clearDrag();
    this.openedId = null;
    this.overlay.setOpened(null);
    this.host.setCursor(null);
  }

  public onPointerDown(pointer: ToolPointer): boolean {
    this.gesture.cancel();
    if (pointer.button !== 0) return false;

    const radius = needsHold(pointer) ? ANNOTATION_HIT_RADIUS_TOUCH_PX : ANNOTATION_HIT_RADIUS_MOUSE_PX;
    const hit = this.overlay.hitTest(pointer.x, pointer.y, radius);
    if (!hit && !this.canCreateAt(pointer)) return false;
    // Sur le vide, seul le sous-outil « zone » prend la main.
    return this.gesture.start(pointer, hit, hit !== null || this.kind === 'zone');
  }

  public onPointerMove(pointer: ToolPointer): void {
    this.gesture.move(pointer);
  }

  public onPointerUp(pointer: ToolPointer): void {
    this.gesture.end(pointer);
  }

  public onPointerCancel(): void {
    this.gesture.cancel();
  }

  public onHover(pointer: ToolPointer | null): void {
    if (this.gesture.active) return;
    if (!pointer) {
      this.overlay.setHighlighted(null);
      this.openedId = null;
      this.overlay.setOpened(null);
      this.host.setCursor(null);
      return;
    }
    const hit = this.overlay.hitTest(pointer.x, pointer.y, ANNOTATION_HIT_RADIUS_MOUSE_PX);
    this.overlay.setHighlighted(hit?.id ?? null, hit !== null);
    if (hit) {
      this.openedId = hit.id;
      this.overlay.setOpened(hit.id);
      this.host.setCursor(hit.edges ? edgeCursor(hit.edges) : 'grab');
      return;
    }
    this.closeOpenedIfAway(pointer);
    this.host.setCursor(this.canCreateAt(pointer) ? 'crosshair' : null);
  }

  // Le calque est synchronisé par `GraphToolset`, l'anneau est en pixels écran.
  public sync(): void {}
  public syncPositions(): void {}

  public destroy(): void {
    this.dragging = null;
    this.gesture.destroy();
  }

  /** Dans le tracé ; une flèche se pose aussi au-dessus ou au-dessous, là où rien ne la gêne. */
  private canCreateAt({ x, y }: ToolPointer): boolean {
    const plot = this.host.getPlotRect();
    if (!plot) return false;
    return isInRect(this.isFreeHeight() ? { ...plot, top: -Infinity, bottom: Infinity } : plot, x, y);
  }

  /** La forme choisie a sa propre hauteur, au lieu de couvrir toute une ligne. */
  private isFreeHeight(): boolean {
    return this.kind === 'zone' && resolveAnnotationShape('zone', this.style.shape) !== 'band';
  }

  private clearDrag(): void {
    this.dragging = null;
    this.overlay.setPreview(null);
    this.overlay.setDraft(null);
    this.overlay.setHighlighted(null);
  }

  /** L'infobulle survolée reste ouverte tant que le pointeur va de la pastille à la bulle. */
  private closeOpenedIfAway(pointer: ToolPointer): void {
    const layout = this.openedId ? this.overlay.getLayout(this.openedId) : null;
    if (layout?.kind === 'note' && layout.bubble) {
      const { tip, bubble } = layout;
      const margin = ANNOTATION_HIT_RADIUS_MOUSE_PX;
      const corridor = {
        left: Math.min(tip.x, bubble.left) - margin,
        top: Math.min(tip.y, bubble.top) - margin,
        right: Math.max(tip.x, bubble.right) + margin,
        bottom: Math.max(tip.y, bubble.bottom) + margin,
      };
      if (isInRect(corridor, pointer.x, pointer.y)) return;
    }
    this.openedId = null;
    this.overlay.setOpened(null);
  }

  private take(hit: AnnotationHit | null, origin: ToolPointer): boolean {
    if (!hit) {
      const plot = this.host.getPlotRect();
      if (!plot) return false;
      this.dragging = {
        kind: 'zone',
        startX: clamp(origin.x, plot.left, plot.right),
        startY: origin.y,
        height: this.zoneHeight(plot, origin.y, origin.y),
        last: origin,
        span: null,
      };
      return true;
    }
    const item = this.overlay.getItem(hit.id);
    const layout = this.overlay.getLayout(hit.id);
    if (!item || !layout) return false;
    const drag: PartDrag = {
      kind: 'part', item, part: hit.part, edges: hit.edges ?? {}, origin, last: origin, patch: null,
    };
    if (layout.kind === 'note') {
      drag.tip = layout.tip;
      if (layout.bubble) {
        drag.offset = {
          dx: (layout.bubble.left + layout.bubble.right) / 2 - layout.tip.x,
          dy: (layout.bubble.top + layout.bubble.bottom) / 2 - layout.tip.y,
        };
      }
    }
    if (layout.kind !== 'note') drag.extent = { top: layout.rect.top, bottom: layout.rect.bottom };
    if (layout.kind === 'episode') {
      drag.offset = { dx: 0, dy: (layout.rect.top + layout.rect.bottom) / 2 - layout.rowY };
    }
    this.dragging = drag;
    this.overlay.setHighlighted(item.id, true);
    return true;
  }

  private drag(pointer: ToolPointer): void {
    const drag = this.dragging;
    if (!drag) return;
    drag.last = pointer;
    if (drag.kind === 'zone') {
      this.drawZone(drag, pointer);
      return;
    }
    drag.patch = this.patchFor(drag, pointer.x - drag.origin.x, pointer.y - drag.origin.y);
    this.overlay.setPreview(drag.item.id, drag.patch ?? undefined);
  }

  private drawZone(zone: ZoneDrag, pointer: ToolPointer): void {
    const plot = this.host.getPlotRect();
    if (!plot) return;
    const x = clamp(pointer.x, plot.left, plot.right);
    const atMs = this.timeAt(Math.min(zone.startX, x));
    const toMs = this.timeAt(Math.max(zone.startX, x));
    zone.span = Math.abs(x - zone.startX) >= ZONE_MIN_WIDTH_PX && atMs !== null && toMs !== null && atMs < toMs
      ? { atMs, toMs }
      : null;
    zone.height = this.zoneHeight(plot, zone.startY, pointer.y);
    this.overlay.setDraft(zone.span && { ...this.style, ...zone.span, ...zone.height });
  }

  /** `null` : rien ne change. */
  private patchFor(drag: PartDrag, dx: number, dy: number): AnnotationChangeEvent['patch'] | null {
    const { item, part } = drag;
    const plot = this.host.getPlotRect();
    if (!plot) return null;
    const tolerance = needsHold(drag.origin) ? GRAB_STILL_TOUCH_PX : GRAB_STILL_MOUSE_PX;
    const stillX = Math.abs(dx) <= tolerance;
    const still = stillX && Math.abs(dy) <= tolerance;

    if (part === 'bubble') {
      if (still || !drag.offset) return null;
      return { offset: { dx: Math.round(drag.offset.dx + dx), dy: Math.round(drag.offset.dy + dy) } };
    }

    if (part === 'tip' || part === 'pin') {
      if (still || !drag.tip) return null;
      const x = clamp(drag.tip.x + dx, plot.left, plot.right);
      const y = clamp(drag.tip.y + dy, plot.top, plot.bottom);
      const atMs = this.timeAt(x);
      if (atMs === null) return null;
      const row = this.host.hitTestPlot(x, y);
      if (row) return { atMs, categoryId: row.categoryId, observableName: row.observableName };
      return { atMs, categoryId: null, observableName: null, yRatio: this.yRatio(plot, y) };
    }

    const time = stillX ? null : this.zoneTimePatch(drag, plot, dx);
    const height = Math.abs(dy) <= tolerance ? null : this.zoneHeightPatch(drag, plot, dy);
    return time || height ? { ...time, ...height } : null;
  }

  /** Nouveaux instants d'une zone, `null` s'ils ne changent pas. */
  private zoneTimePatch(
    { item, part, edges }: PartDrag, plot: ScreenRect, dx: number,
  ): Pick<AnnotationChangeEvent['patch'], 'atMs' | 'toMs'> | null {
    if (item.toMs === undefined) return null;
    const startX = this.host.timeToX(item.atMs);
    const endX = this.host.timeToX(item.toMs);
    if (startX === null || endX === null) return null;
    if (part === 'zone-label') {
      const from = this.host.xToTime(startX);
      const to = this.host.xToTime(startX + this.boundZoneMove(dx, startX, endX));
      if (from === null || to === null) return null;
      const delta = Math.round(to - from);
      return delta ? { atMs: item.atMs + delta, toMs: item.toMs + delta } : null;
    }
    if (edges.x === 'start') {
      const x = Math.min(clamp(startX + dx, plot.left, plot.right), endX - ZONE_MIN_WIDTH_PX);
      const atMs = this.timeAt(x);
      return atMs === null || atMs === item.atMs || atMs >= item.toMs ? null : { atMs };
    }
    if (edges.x !== 'end') return null;
    const x = Math.max(clamp(endX + dx, plot.left, plot.right), startX + ZONE_MIN_WIDTH_PX);
    const toMs = this.timeAt(x);
    return toMs === null || toMs === item.toMs || toMs <= item.atMs ? null : { toMs };
  }

  /**
   * Nouvelle hauteur d'une zone, `null` si elle ne change pas : d'autres lignes,
   * ou un autre décalage pour une flèche à hauteur libre. Une flèche emmenée hors
   * du tracé quitte ses lignes ; une bande en a toujours.
   */
  private zoneHeightPatch(
    { item, part, edges, extent, offset }: PartDrag, plot: ScreenRect, dy: number,
  ): AnnotationChangeEvent['patch'] | null {
    if (!extent) return null;
    const plotRows = this.host.getPlotRows();
    let rows: CoveredRow[] | null = null;
    if (edges.y) {
      rows = resizeRows(plotRows, item.rows ?? [], extent, edges.y, extent[edges.y] + dy);
    } else if (part === 'zone-label' && offset) {
      return { offset: { dx: 0, dy: Math.round(offset.dy + dy) } };
    } else if (part === 'zone-label' && item.rows) {
      const y = (extent.top + extent.bottom) / 2 + dy;
      if (resolveAnnotationShape('zone', item.shape) !== 'band' && (y < plot.top || y > plot.bottom)) {
        return { rows: null, categoryId: null, observableName: null, ...this.freeHeight(plot, y) };
      }
      rows = moveRows(plotRows, item.rows, dy);
    }
    return rows && !sameRows(item.rows, rows) ? { rows } : null;
  }

  /**
   * Déplacement d'une zone borné pour qu'une part reste dans le tracé visible,
   * et la zone saisissable. Une zone déjà au-delà ne saute pas : elle ne peut
   * que revenir.
   */
  private boundZoneMove(dx: number, startX: number, endX: number): number {
    const area = this.host.getPlotArea();
    if (!area) return 0;
    const kept = Math.min(ZONE_MIN_VISIBLE_PX, endX - startX, area.right - area.left);
    return clamp(
      dx,
      Math.min(0, area.left + kept - endX),
      Math.max(0, area.right - kept - startX),
    );
  }

  /** L'aperçu et l'ébauche restent jusqu'aux annotations suivantes. */
  private drop(pointer: ToolPointer): void {
    const drag = this.dragging;
    this.dragging = null;
    this.overlay.setHighlighted(null);
    if (drag?.kind === 'zone') {
      if (!drag.span) return;
      this.emitCreate(pointer, {
        kind: 'zone',
        ...drag.span,
        ...drag.height,
      });
    } else if (drag?.patch) {
      this.host.emit('annotationChange', { id: drag.item.id, patch: drag.patch });
    }
  }

  private tap(hit: AnnotationHit | null, down: ToolPointer, pointer: ToolPointer): void {
    // Le bord haut ou bas d'une zone suit une ligne du graphe : un toucher y pose une bulle.
    const onRowLimit = this.kind === 'note' && hit?.edges?.y !== undefined && !hit.edges.x
      && this.overlay.getLayout(hit.id)?.kind === 'zone' && this.canCreateAt(down);
    if (hit && !onRowLimit) {
      this.host.emit('annotationTap', {
        id: hit.id,
        client: { x: pointer.clientX, y: pointer.clientY },
      });
      return;
    }
    if (this.kind !== 'note') return;
    const { x, y } = down;
    const plot = this.host.getPlotRect();
    const atMs = this.timeAt(x);
    if (!plot || atMs === null) return;
    const row = this.host.hitTestPlot(x, y);
    this.emitCreate(pointer, {
      kind: 'note',
      atMs,
      ...(row
        ? {
          categoryId: row.categoryId,
          ...(row.observableName ? { observableName: row.observableName } : {}),
        }
        : { yRatio: this.yRatio(plot, y) }),
    });
  }

  private emitCreate(pointer: ToolPointer, event: Omit<AnnotationCreateEvent, 'client'>): void {
    this.host.emit('annotationCreate', { ...event, client: { x: pointer.clientX, y: pointer.clientY } });
  }

  /**
   * Hauteur d'une zone tracée de `from` à `to` : toutes les catégories traversées.
   * Une flèche commencée hors du tracé, ou une double flèche sur une seule
   * catégorie, a une hauteur libre. Une bande hors des lignes prend tout le tracé.
   */
  private zoneHeight(plot: ScreenRect, from: number, to: number): ZoneHeight {
    const shape = resolveAnnotationShape('zone', this.style.shape);
    const outside = from < plot.top || from > plot.bottom;
    const rows = outside ? [] : categoriesBetween(this.host.getPlotRows(), from, to);
    if (rows.length > (shape === 'span' ? 1 : 0)) return { rows };
    if (shape === 'band') return {};
    const anchor = rows[0] && this.host.getRowAnchor(rows[0].categoryId);
    if (!rows[0] || !anchor) return this.freeHeight(plot, from);
    return { categoryId: rows[0].categoryId, offset: { dx: 0, dy: Math.round(from - anchor.y) } };
  }

  /** Hauteur libre, par rapport au tracé et au-delà. */
  private freeHeight(plot: ScreenRect, y: number): { yRatio: number; offset: { dx: number; dy: number } } {
    return { yRatio: this.yRatio(plot, y), offset: { dx: 0, dy: Math.round(y - clamp(y, plot.top, plot.bottom)) } };
  }

  private timeAt(x: number): number | null {
    const ms = this.host.xToTime(x);
    return ms === null || !Number.isFinite(ms) ? null : Math.round(ms);
  }

  private yRatio(plot: ScreenRect, y: number): number {
    return plot.bottom > plot.top ? clamp((y - plot.top) / (plot.bottom - plot.top), 0, 1) : 0;
  }
}
