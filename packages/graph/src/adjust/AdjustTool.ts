import { DisplayModeEnum, type AdjustMark, type AdjustSegment } from '@actograph/core';
import {
  BUBBLE_CLEARANCE_MOUSE_PX,
  BUBBLE_CLEARANCE_TOUCH_PX,
  GRAB_DIRECTION_PX,
  GRAB_RADIUS_MOUSE_PX,
  GRAB_RADIUS_TOUCH_PX,
  GRAB_SEGMENT_MIN_MOUSE_PX,
  GRAB_SEGMENT_MIN_TOUCH_PX,
  GRAB_STILL_MOUSE_PX,
  GRAB_STILL_TOUCH_PX,
} from '../interaction/constants';
import { GrabGesture, type GrabGestureOptions } from '../interaction/GrabGesture';
import { needsHold } from '../interaction/hold-to-grab';
import { clamp, isInRect } from '../interaction/screen-geometry';
import type {
  AdjustDensityEvent,
  AdjustDropEvent,
  AdjustOptions,
  AdjustScreenTarget,
  AdjustTapEvent,
  AdjustTargets,
  GraphTool,
  GraphToolHost,
  ToolPointer,
} from '../interaction/types';
import { AdjustOverlay, type AdjustBubble, type AdjustHighlight } from './AdjustOverlay';
import {
  buildAdjustScene,
  hitAdjustScene,
  isMarkMovable,
  placeMark,
  type AdjustHit,
  type AdjustScene,
  type PlacedMark,
} from './adjust-geometry';
import {
  buildPreview,
  collectTouched,
  computePreviewShapes,
  type AdjustEdit,
  type AdjustPreview,
  type AdjustSubject,
  type TouchedTargets,
} from './adjust-preview';

/** Une cible prise en main. */
interface Drag {
  subject: AdjustSubject;
  touched: TouchedTargets;
  /** Point de prise : le déplacement se compte à partir de là. */
  origin: ToolPointer;
  originMs: number;
  /** Lignes où un segment peut se poser ; vide s'il ne change pas de ligne. */
  rows: string[];
  /** Sens du geste, `null` tant qu'il n'est pas décidé. */
  direction: 'horizontal' | 'vertical' | null;
  last: ToolPointer;
  /** Ce que donnerait un relâchement, `null` si rien n'a changé. */
  drop: AdjustDropEvent | null;
}

interface Edited {
  edit: AdjustEdit;
  drop: AdjustDropEvent | null;
  text: string;
}

const NOTHING_MOVED: ReadonlyMap<string, number> = new Map();
const NO_IDS: ReadonlySet<string> = new Set();

/**
 * Outil Ajuster : prendre en main un changement d'état, un segment ou un
 * événement, le glisser avec un aperçu, et le relâcher. Émet `adjustTap`,
 * `adjustDrop` et `adjustDensity` ; n'écrit rien lui-même.
 *
 * Après un relâchement, l'aperçu reste figé jusqu'au dessin suivant (`sync`) ou
 * jusqu'à `clearPreview`. D'ici là les cibles ne correspondent plus au tracé :
 * l'outil ne prend et n'ouvre rien.
 */
export class AdjustTool implements GraphTool {
  readonly id = 'adjust' as const;

  private targets: AdjustTargets | null = null;
  private options: AdjustOptions = {};
  private active = false;
  /** Doigt ou stylet au dernier geste : zones de saisie plus larges. */
  private coarse = false;
  private scene: AdjustScene = { marks: [], disabled: NO_IDS, segments: [] };
  private openEndMs: number | null = null;
  private density: AdjustDensityEvent | null = null;
  private highlighted: AdjustHit | null = null;
  private dragging: Drag | null = null;
  /** Aperçu relâché, en attente du dessin qui suit l'écriture. */
  private frozen: AdjustPreview | null = null;
  /** `GraphToolHost.getRevision` au dernier placement, `null` s'il est à refaire. */
  private placedRevision: number | null = null;
  private readonly overlay: AdjustOverlay;
  private readonly gesture: GrabGesture<AdjustHit | null>;

  constructor(private readonly host: GraphToolHost, options: GrabGestureOptions = {}) {
    this.overlay = new AdjustOverlay(host);
    this.gesture = new GrabGesture<AdjustHit | null>(host, {
      onGrab: (hit, origin) => this.take(hit, origin),
      onDrag: (pointer) => {
        if (this.dragging) this.drag(this.dragging, pointer);
      },
      onDrop: () => this.drop(),
      onTap: (hit, down, pointer) => this.tap(hit, down, pointer),
      onCancel: (grabbed) => this.release(grabbed),
    }, options);
  }

  /** Nouvelles cibles : un geste en cours est abandonné. Dessinées au `sync` ou `syncPositions` suivant. */
  public setTargets(targets: AdjustTargets | null): void {
    this.onPointerCancel();
    this.targets = targets;
    this.placedRevision = null;
  }

  public setOptions(options: AdjustOptions): void {
    this.options = options;
  }

  /** Retire l'aperçu d'un glisser relâché (écriture refusée). */
  public clearPreview(): void {
    if (!this.frozen) return;
    this.frozen = null;
    this.overlay.clearPreview();
    this.refresh();
  }

  /** Cibles à l'écran (pixels du canevas), pour les essais automatisés et le diagnostic. */
  public getScreenTargets(): AdjustScreenTarget[] {
    if (!this.active) return [];
    const { marks, segments } = this.scene;
    return [
      ...marks.map((placed): AdjustScreenTarget => ({
        kind: 'mark', id: placed.mark.id, categoryId: placed.mark.categoryId,
        observableName: placed.mark.observableName, x: placed.x, y: placed.y, offered: this.isOffered(placed),
      })),
      ...segments.map(({ segment, left, right, y, offered }): AdjustScreenTarget => ({
        kind: 'segment', id: segment.id, categoryId: segment.categoryId, observableName: segment.observableName,
        x: (left + right) / 2, y, offered,
      })),
    ];
  }

  public activate(): void {
    this.active = true;
    this.density = null;
    this.overlay.setVisible(true);
  }

  public deactivate(): void {
    this.active = false;
    this.gesture.cancel();
    this.frozen = null;
    this.setHighlighted(null);
    this.overlay.clearPreview();
    this.overlay.setVisible(false);
    this.host.setCursor(null);
  }

  public onPointerDown(pointer: ToolPointer): boolean {
    this.gesture.cancel();
    if (this.frozen || pointer.button !== 0) return false;
    this.setCoarse(needsHold(pointer));

    const hit = this.hitTest(pointer);
    const area = this.host.getPlotArea();
    if (!hit && !(area && isInRect(area, pointer.x, pointer.y))) return false;
    const grabbable = hit !== null && this.isGrabbable(hit);
    if (grabbable) this.setHighlighted(hit);
    return this.gesture.start(pointer, hit, grabbable);
  }

  public onPointerMove(pointer: ToolPointer): void {
    this.gesture.move(pointer);
  }

  public onPointerUp(pointer: ToolPointer): void {
    this.gesture.end(pointer);
  }

  public onPointerCancel(): void {
    this.gesture.cancel();
    this.setHighlighted(null);
  }

  public onHover(pointer: ToolPointer | null): void {
    if (this.gesture.active) return;
    if (!pointer || this.frozen) {
      this.setHighlighted(null);
      this.host.setCursor(null);
      return;
    }
    this.setCoarse(false);
    const hit = this.hitTest(pointer);
    const grabbable = hit && this.isGrabbable(hit) ? hit : null;
    this.setHighlighted(grabbable);
    if (grabbable?.kind === 'mark' && grabbable.placed.shape === 'handle') this.host.setCursor('ew-resize');
    else this.host.setCursor(grabbable ? 'grab' : 'default');
  }

  public sync(): void {
    if (this.frozen) {
      this.frozen = null;
      this.overlay.clearPreview();
    }
    this.openEndMs = this.host.getOpenStateEndMs();
    this.placedRevision = null;
    this.syncPositions();
  }

  public syncPositions(): void {
    if (!this.active || this.placedRevision === this.host.getRevision()) return;
    this.refresh();
    if (this.dragging) this.drag(this.dragging, this.dragging.last);
    else if (this.frozen) this.presentPreview(this.frozen, null);
  }

  public destroy(): void {
    this.dragging = null;
    this.gesture.destroy();
    this.overlay.destroy();
  }

  private get radius(): number {
    return this.coarse ? GRAB_RADIUS_TOUCH_PX : GRAB_RADIUS_MOUSE_PX;
  }

  private setCoarse(coarse: boolean): void {
    if (coarse === this.coarse) return;
    this.coarse = coarse;
    this.refresh();
    this.host.requestRender();
  }

  /** Replace les cibles à l'écran, décide lesquelles se saisissent, et les redessine. */
  private refresh(): void {
    if (!this.active) return;
    this.placedRevision = this.host.getRevision();
    this.scene = buildAdjustScene(this.targets, this.host, {
      radius: this.radius,
      minFreeWidth: this.coarse ? GRAB_SEGMENT_MIN_TOUCH_PX : GRAB_SEGMENT_MIN_MOUSE_PX,
      openEndMs: this.openEndMs,
    });
    const touched = this.dragging?.touched.marks ?? this.frozen?.marks;
    this.overlay.drawTargets(this.scene, touched ? new Set(touched.map((mark) => mark.id)) : NO_IDS);
    if (this.highlighted) this.setHighlighted(this.findAgain(this.highlighted), true);

    const { marks, disabled } = this.scene;
    const disabledCount = disabled.size;
    const offered = marks.filter((placed) => this.isOffered(placed)).length;
    if (this.density?.disabledCount === disabledCount && this.density.offered === offered) return;
    this.density = { disabledCount, offered };
    this.host.emit('adjustDensity', this.density);
  }

  /** Se saisit : ni trop proche d'une autre, ni immobile. */
  private isOffered({ mark }: PlacedMark): boolean {
    return !this.scene.disabled.has(mark.id) && isMarkMovable(mark);
  }

  /** La même cible après un nouveau placement, `null` si elle ne se saisit plus. */
  private findAgain(hit: AdjustHit): AdjustHit | null {
    if (hit.kind === 'segment') {
      const placed = this.scene.segments.find(({ segment }) => segment.id === hit.placed.segment.id);
      return placed?.offered ? { kind: 'segment', placed } : null;
    }
    const { id } = hit.placed.mark;
    const placed = this.scene.marks.find(({ mark }) => mark.id === id);
    return placed && !this.scene.disabled.has(id) ? { kind: 'mark', placed } : null;
  }

  private hitTest({ x, y }: ToolPointer): AdjustHit | null {
    return hitAdjustScene(this.scene, x, y, this.radius, this.host.hitTestPlot(x, y));
  }

  private isGrabbable(hit: AdjustHit): boolean {
    if (hit.kind === 'segment') return hit.placed.offered;
    return hit.kind === 'mark' && isMarkMovable(hit.placed.mark);
  }

  private setHighlighted(hit: AdjustHit | null, force = false): void {
    const same = hit?.kind === this.highlighted?.kind && hit?.placed === this.highlighted?.placed;
    if (same && !force) return;
    this.highlighted = hit;
    this.host.setHoverSuppressed(hit !== null);
    this.overlay.drawHighlight(hit?.kind === 'dense' ? null : hit as AdjustHighlight | null);
    this.host.requestRender();
  }

  /** Geste interrompu : rien n'est écrit. L'aperçu d'un glisser déjà relâché reste en place. */
  private release(grabbed: boolean): void {
    this.setHighlighted(null);
    if (grabbed) this.endDrag();
  }

  /** Remet les cibles où elles étaient. */
  private endDrag(): void {
    this.dragging = null;
    this.host.setCursor(null);
    this.overlay.clearPreview();
    this.refresh();
    this.host.requestRender();
  }

  private take(pressed: AdjustHit | null, origin: ToolPointer): boolean {
    const { targets } = this;
    const originMs = this.host.xToTime(origin.x);
    // La vue a pu changer pendant l'appui : la cible doit toujours se saisir.
    const hit = pressed && this.findAgain(pressed);
    if (!targets || originMs === null || !hit) return false;

    const subject: AdjustSubject = hit.kind === 'segment'
      ? { kind: 'segment', segment: hit.placed.segment }
      : { kind: 'mark', mark: hit.placed.mark };
    const rows = subject.kind === 'segment' ? this.reachableRows(subject.segment) : [];
    this.dragging = {
      subject,
      touched: collectTouched(targets, subject),
      origin,
      originMs,
      rows,
      direction: rows.length > 0 ? null : 'horizontal',
      last: origin,
      drop: null,
    };
    this.setHighlighted(null);
    const handle = hit.kind === 'mark' && hit.placed.shape === 'handle';
    this.host.setCursor(handle ? 'ew-resize' : 'grabbing');
    this.refresh();
    return true;
  }

  private drop(): void {
    const drag = this.dragging;
    if (!drag?.drop) {
      this.endDrag();
      return;
    }
    this.dragging = null;
    this.host.setCursor(null);
    this.frozen = this.edited(drag).preview;
    this.presentPreview(this.frozen, null);
    this.host.emit('adjustDrop', drag.drop);
  }

  /** Observables où poser le segment : catégorie en traits, avec une autre ligne affichée. */
  private reachableRows({ categoryId, observableName }: AdjustSegment): string[] {
    if (this.host.getRowAnchor(categoryId, observableName)?.displayMode !== DisplayModeEnum.Normal) return [];
    const names = this.targets?.categories.find((category) => category.categoryId === categoryId)?.observableNames;
    const rows = (names ?? []).filter((name) => this.host.getRowAnchor(categoryId, name));
    return rows.some((name) => name !== observableName) ? rows : [];
  }

  private drag(drag: Drag, pointer: ToolPointer): void {
    drag.last = pointer;
    if (drag.direction === null) {
      const dx = Math.abs(pointer.x - drag.origin.x);
      const dy = Math.abs(pointer.y - drag.origin.y);
      if (Math.max(dx, dy) > GRAB_DIRECTION_PX) drag.direction = dy > dx ? 'vertical' : 'horizontal';
    }
    const { preview, drop, text } = this.edited(drag);
    drag.drop = drop;
    this.presentPreview(preview, {
      text,
      x: pointer.x,
      y: pointer.y,
      clearance: pointer.pointerType === 'mouse' ? BUBBLE_CLEARANCE_MOUSE_PX : BUBBLE_CLEARANCE_TOUCH_PX,
    });
  }

  private presentPreview(preview: AdjustPreview, bubble: AdjustBubble | null): void {
    const area = this.host.getPlotArea();
    const marks = area
      ? preview.marks
        .map((mark) => placeMark(mark, this.host, area))
        .filter((placed): placed is PlacedMark => placed !== null)
      : [];
    this.overlay.drawPreview(computePreviewShapes(preview, this.host), marks, bubble);
    this.host.requestRender();
  }

  private edited(drag: Drag): Edited & { preview: AdjustPreview } {
    const edited = drag.subject.kind === 'mark'
      ? this.moveMark(drag, drag.subject.mark)
      : this.editSegment(drag, drag.subject.segment);
    return { ...edited, preview: buildPreview(drag.touched, edited.edit, this.openEndMs) };
  }

  private moveMark(drag: Drag, mark: AdjustMark): Edited {
    const toMs = this.movedInstant(drag, mark.atMs, mark.minMs, mark.maxMs, mark.categoryId);
    return {
      edit: { moved: new Map([[mark.id, toMs]]) },
      drop: toMs === mark.atMs
        ? null
        : { gesture: 'move-mark', id: mark.id, categoryId: mark.categoryId, toMs },
      text: this.formatTime(toMs),
    };
  }

  private editSegment(drag: Drag, segment: AdjustSegment): Edited {
    const { id, categoryId, startMs, endMs, startMarkId, endMarkId } = segment;
    if (drag.direction === 'vertical') {
      const name = this.nearestRow(categoryId, drag.rows, drag.last.y) ?? segment.observableName;
      return {
        edit: { moved: NOTHING_MOVED, observable: { segmentId: id, name } },
        drop: name === segment.observableName
          ? null
          : { gesture: 'change-row', id, categoryId, observableName: name },
        text: name,
      };
    }
    const deltaMs = drag.direction === null ? 0 : this.movedInstant(
      drag, startMs, startMs + segment.minDeltaMs, startMs + segment.maxDeltaMs, categoryId,
    ) - startMs;
    const moved = new Map<string, number>();
    if (startMarkId !== null) moved.set(startMarkId, startMs + deltaMs);
    if (endMarkId !== null && endMs !== null) moved.set(endMarkId, endMs + deltaMs);
    const start = this.formatTime(startMs + deltaMs);
    return {
      edit: { moved },
      drop: deltaMs === 0 ? null : { gesture: 'move-segment', id, categoryId, deltaMs },
      text: endMs === null
        ? start
        : `${start} – ${this.formatTime(endMarkId === null ? endMs : endMs + deltaMs)}`,
    };
  }

  /**
   * Instant de `fromMs` après le déplacement du pointeur : dans la zone du
   * tracé, dans ses bornes, accroché. Près du point de prise, `fromMs` même.
   */
  private movedInstant(drag: Drag, fromMs: number, min: number, max: number, categoryId: string): number {
    const { origin, originMs, last } = drag;
    const still = last.pointerType === 'mouse' ? GRAB_STILL_MOUSE_PX : GRAB_STILL_TOUCH_PX;
    if (Math.abs(last.x - origin.x) <= still) return fromMs;
    const area = this.host.getPlotArea();
    const msPerPixel = this.host.msPerPixel();
    if (!area || msPerPixel === null) return fromMs;
    const pointerMs = this.host.xToTime(clamp(last.x, area.left, area.right));
    if (pointerMs === null) return fromMs;

    const wanted = clamp(Math.round(fromMs + pointerMs - originMs), min, max);
    const snapped = this.options.snapTime?.(wanted, { msPerPixel, min, max, fromMs, categoryId }) ?? wanted;
    return Number.isFinite(snapped) ? clamp(Math.round(snapped), min, max) : wanted;
  }

  private nearestRow(categoryId: string, rows: readonly string[], y: number): string | null {
    let best: string | null = null;
    let bestDistance = Infinity;
    for (const name of rows) {
      const anchor = this.host.getRowAnchor(categoryId, name);
      const distance = anchor ? Math.abs(anchor.y - y) : Infinity;
      if (distance < bestDistance) {
        best = name;
        bestDistance = distance;
      }
    }
    return best;
  }

  private formatTime(ms: number): string {
    return this.options.formatTime?.(ms) ?? this.host.formatTime(ms);
  }

  private tap(hit: AdjustHit | null, down: ToolPointer, pointer: ToolPointer): void {
    if (needsHold(pointer)) this.setHighlighted(null);
    if (this.host.toggleTooltip(down)) return;
    const target = this.tapTarget(down, hit);
    if (!target) return;
    const event: AdjustTapEvent = {
      target,
      client: { x: pointer.clientX, y: pointer.clientY },
      pointerType: pointer.pointerType,
    };
    this.host.emit('adjustTap', event);
  }

  private tapTarget({ x, y }: ToolPointer, hit: AdjustHit | null): AdjustTapEvent['target'] | null {
    if (hit && hit.kind !== 'segment') {
      const { id, categoryId, observableName, atMs } = hit.placed.mark;
      return { kind: hit.kind, id, categoryId, observableName, timeMs: atMs };
    }
    const ms = this.host.xToTime(x);
    if (ms === null || !Number.isFinite(ms)) return null;
    const timeMs = Math.round(ms);
    if (hit) {
      const { id, categoryId, observableName } = hit.placed.segment;
      return { kind: 'segment', id, categoryId, observableName, timeMs };
    }
    const row = this.host.hitTestPlot(x, y);
    if (!row) return { kind: 'none', timeMs };
    return {
      kind: 'row',
      categoryId: row.categoryId,
      ...(row.observableName ? { observableName: row.observableName } : {}),
      timeMs,
    };
  }
}
