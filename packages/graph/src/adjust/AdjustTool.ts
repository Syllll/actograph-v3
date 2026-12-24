import { DisplayModeEnum, type AdjustMark, type AdjustSegment } from '@actograph/core';
import { HoldFeedback, type FrameOptions } from '../interaction/hold-feedback';
import { HOLD_RING_OUTER_RADIUS_PX } from '../interaction/hold-ring';
import { HoldToGrab, type HoldToGrabOptions } from '../interaction/hold-to-grab';
import {
  GRAB_DIRECTION_PX,
  GRAB_HOLD_TOLERANCE_PX,
  GRAB_MOUSE_THRESHOLD_PX,
  GRAB_RADIUS_MOUSE_PX,
  GRAB_RADIUS_TOUCH_PX,
  GRAB_SEGMENT_MIN_MOUSE_PX,
  GRAB_SEGMENT_MIN_TOUCH_PX,
  GRAB_STILL_MOUSE_PX,
  GRAB_STILL_TOUCH_PX,
  type AdjustDensityEvent,
  type AdjustDropEvent,
  type AdjustOptions,
  type AdjustScreenTarget,
  type AdjustTapEvent,
  type AdjustTargets,
  type GraphTool,
  type GraphToolHost,
  type ScreenRect,
  type ToolPointer,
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

/** Place laissée sous la bulle de temps : la poignée à la souris, l'anneau au doigt. */
const BUBBLE_CLEARANCE_MOUSE_PX = 26;
const BUBBLE_CLEARANCE_TOUCH_PX = HOLD_RING_OUTER_RADIUS_PX + 10;

export type AdjustToolOptions = HoldToGrabOptions & FrameOptions;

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

interface Gesture {
  down: ToolPointer;
  hit: AdjustHit | null;
  /** Le pointeur a trop bougé pour un toucher. */
  moved: boolean;
  drag: Drag | null;
}

interface Edited {
  edit: AdjustEdit;
  drop: AdjustDropEvent | null;
  text: string;
}

const NOTHING_MOVED: ReadonlyMap<string, number> = new Map();
const NO_IDS: ReadonlySet<string> = new Set();

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const inRect = (rect: ScreenRect, x: number, y: number): boolean =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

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
  private gesture: Gesture | null = null;
  /** Aperçu relâché, en attente du dessin qui suit l'écriture. */
  private frozen: AdjustPreview | null = null;
  private readonly overlay: AdjustOverlay;
  private readonly grab: HoldToGrab;
  private readonly feedback: HoldFeedback;

  constructor(protected readonly host: GraphToolHost, options: AdjustToolOptions = {}) {
    this.overlay = new AdjustOverlay(host);
    this.grab = new HoldToGrab(options);
    this.feedback = new HoldFeedback(host, options);
  }

  /** Nouvelles cibles : un geste en cours est abandonné. Dessinées au `sync` ou `syncPositions` suivant. */
  public setTargets(targets: AdjustTargets | null): void {
    this.onPointerCancel();
    this.targets = targets;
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
    const { marks, disabled, segments } = this.scene;
    return [
      ...marks.map(({ mark, x, y }): AdjustScreenTarget => ({
        kind: 'mark', id: mark.id, categoryId: mark.categoryId, observableName: mark.observableName, x, y,
        offered: !disabled.has(mark.id) && isMarkMovable(mark),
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
    this.abandon();
    this.frozen = null;
    this.setHighlighted(null);
    this.overlay.clearPreview();
    this.overlay.setVisible(false);
    this.host.setCursor(null);
  }

  public handlesTaps(): boolean {
    return true;
  }

  public onPointerDown(pointer: ToolPointer): boolean {
    this.abandon();
    if (this.frozen || pointer.button !== 0) return false;
    this.setCoarse(pointer.pointerType !== 'mouse');

    const hit = this.hitTest(pointer);
    const area = this.host.getPlotArea();
    if (!hit && !(area && inRect(area, pointer.x, pointer.y))) return false;
    this.gesture = { down: pointer, hit, moved: false, drag: null };
    if (!hit || !this.isGrabbable(hit)) return false;

    this.grab.start(pointer, {
      onGrab: (current) => this.take(current),
      onAbort: () => {
        this.feedback.stop();
        this.setHighlighted(null);
      },
    });
    this.setHighlighted(hit);
    if (!HoldToGrab.needsHold(pointer)) return true;
    this.feedback.start(pointer, () => this.grab.progress());
    return false;
  }

  public onPointerMove(pointer: ToolPointer): void {
    const { gesture } = this;
    if (!gesture || pointer.pointerId !== gesture.down.pointerId) return;
    const tolerance = pointer.pointerType === 'mouse' ? GRAB_MOUSE_THRESHOLD_PX : GRAB_HOLD_TOLERANCE_PX;
    if (Math.hypot(pointer.x - gesture.down.x, pointer.y - gesture.down.y) > tolerance) gesture.moved = true;
    this.grab.move(pointer);
    if (!gesture.drag) return;
    this.feedback.moveTo(pointer.x, pointer.y);
    this.drag(gesture.drag, pointer);
  }

  public onPointerUp(pointer: ToolPointer): void {
    const { gesture } = this;
    if (!gesture || pointer.pointerId !== gesture.down.pointerId) return;
    const drag = gesture.drag;
    if (drag) this.drag(drag, pointer);
    this.abandon();

    if (!drag) {
      if (HoldToGrab.needsHold(pointer)) this.setHighlighted(null);
      if (!gesture.moved) this.tap(gesture, pointer);
      return;
    }
    this.host.setCursor(null);
    if (!drag.drop) {
      this.overlay.clearPreview();
      this.refresh();
      this.host.requestRender();
      return;
    }
    this.frozen = this.edited(drag).preview;
    this.presentPreview(this.frozen, null);
    this.host.emit('adjustDrop', drag.drop);
  }

  public onPointerCancel(): void {
    const dragging = !!this.gesture?.drag;
    this.abandon();
    this.setHighlighted(null);
    // Sans prise en cours, l'aperçu d'un glisser déjà relâché reste en place.
    if (!dragging) return;
    this.host.setCursor(null);
    this.overlay.clearPreview();
    this.refresh();
    this.host.requestRender();
  }

  public onHover(pointer: ToolPointer | null): void {
    if (this.gesture) return;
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
    this.syncPositions();
  }

  public syncPositions(): void {
    if (!this.active) return;
    this.refresh();
    const drag = this.gesture?.drag;
    if (drag) this.drag(drag, drag.last);
    else if (this.frozen) this.presentPreview(this.frozen, null);
  }

  public destroy(): void {
    this.gesture = null;
    this.grab.cancel();
    this.feedback.destroy();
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
    this.scene = buildAdjustScene(this.targets, this.host, {
      radius: this.radius,
      minFreeWidth: this.coarse ? GRAB_SEGMENT_MIN_TOUCH_PX : GRAB_SEGMENT_MIN_MOUSE_PX,
      openEndMs: this.openEndMs,
    });
    const touched = this.gesture?.drag?.touched.marks ?? this.frozen?.marks;
    this.overlay.drawTargets(this.scene, touched ? new Set(touched.map((mark) => mark.id)) : NO_IDS);
    if (this.highlighted) this.setHighlighted(this.findAgain(this.highlighted), true);

    const denseGroups = this.scene.disabled.size;
    const offered = this.scene.marks.length - denseGroups;
    if (this.density?.denseGroups === denseGroups && this.density.offered === offered) return;
    this.density = { denseGroups, offered };
    this.host.emit('adjustDensity', this.density);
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

  /** Clôt le geste et l'appui maintenu, sans toucher à l'aperçu. */
  private abandon(): void {
    this.gesture = null;
    this.grab.cancel();
    this.feedback.stop();
  }

  /** La cible est prise : la suite du geste appartient à l'outil. */
  private take(pointer: ToolPointer): void {
    const { gesture, targets } = this;
    if (!gesture?.hit || !targets) return;
    const hold = HoldToGrab.needsHold(pointer);
    // À la souris, la cible reste sous le point d'appui ; au doigt, le
    // tremblement de l'appui maintenu ne compte pas.
    const origin = hold ? pointer : gesture.down;
    const originMs = this.host.xToTime(origin.x);
    // La vue a pu changer pendant l'appui : la cible doit toujours se saisir.
    const hit = this.findAgain(gesture.hit);
    if (originMs === null || !hit || (hold && !this.host.takeGesture(pointer.pointerId))) {
      this.abandon();
      this.setHighlighted(null);
      return;
    }
    if (hold) this.feedback.grab(pointer);

    const subject: AdjustSubject = hit.kind === 'segment'
      ? { kind: 'segment', segment: hit.placed.segment }
      : { kind: 'mark', mark: hit.placed.mark };
    const rows = subject.kind === 'segment' ? this.reachableRows(subject.segment) : [];
    gesture.drag = {
      subject,
      touched: collectTouched(targets, subject),
      origin,
      originMs,
      rows,
      direction: rows.length > 0 ? null : 'horizontal',
      last: pointer,
      drop: null,
    };
    this.setHighlighted(null);
    const handle = hit.kind === 'mark' && hit.placed.shape === 'handle';
    this.host.setCursor(handle ? 'ew-resize' : 'grabbing');
    this.refresh();
    this.drag(gesture.drag, pointer);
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
    const snapped = this.options.snapTime?.(wanted, { msPerPixel, min, max, categoryId }) ?? wanted;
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

  private tap({ down, hit }: Gesture, pointer: ToolPointer): void {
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
