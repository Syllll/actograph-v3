import type { ResolvedAnnotation } from '@actograph/core';
import { HoldRing } from '../interaction/hold-ring';
import { HoldToGrab, type HoldToGrabOptions } from '../interaction/hold-to-grab';
import {
  GRAB_HOLD_TOLERANCE_PX,
  GRAB_MOUSE_THRESHOLD_PX,
  GRAB_RADIUS_MOUSE_PX,
  GRAB_RADIUS_TOUCH_PX,
  type AnnotationChangeEvent,
  type AnnotationCreateEvent,
  type AnnotationToolKind,
  type GraphTool,
  type GraphToolHost,
  type ToolPointer,
} from '../interaction/types';
import type { AnnotationHit, AnnotationOverlay } from './AnnotationOverlay';
import type { Point, Rect } from './annotation-layout';

/** Largeur minimale d'une zone, en pixels écran. */
export const ZONE_MIN_WIDTH_PX = 6;
/** En deçà, le geste est revenu à son point de départ. */
const STILL_PX = 1;
const VIBRATION_MS = 15;

export interface AnnotateToolOptions extends HoldToGrabOptions {
  requestFrame?: (callback: () => void) => unknown;
  cancelFrame?: (handle: unknown) => void;
}

/** Position d'origine d'une partie saisie. */
interface DragOrigin {
  item: ResolvedAnnotation;
  part: AnnotationHit['part'];
  /** Pointe d'une note. */
  tip?: Point;
  /** Décalage de la bulle telle qu'elle est affichée. */
  offset?: { dx: number; dy: number };
}

interface Gesture {
  down: ToolPointer;
  hit: AnnotationHit | null;
  /** Le pointeur a trop bougé pour un toucher. */
  moved: boolean;
  grabbed: boolean;
  drag?: DragOrigin;
  patch?: AnnotationChangeEvent['patch'] | null;
  zone?: { startX: number; categoryId?: string; span: { atMs: number; toMs: number } | null };
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const inRect = (rect: Rect, x: number, y: number): boolean =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

/**
 * Outil Annoter : poser une bulle ou une zone, ouvrir une annotation, déplacer
 * la bulle, la pointe ou les bords d'une zone. Émet `annotationTap`,
 * `annotationCreate` et `annotationChange` ; n'écrit rien lui-même.
 */
export class AnnotateTool implements GraphTool {
  readonly id = 'annotate' as const;

  private kind: AnnotationToolKind = 'note';
  private gesture: Gesture | null = null;
  private frame: unknown = null;
  /** Infobulle ouverte par le survol. */
  private openedId: string | null = null;
  private readonly grab: HoldToGrab;
  private readonly ring = new HoldRing();
  private readonly requestFrame: (callback: () => void) => unknown;
  private readonly cancelFrame: (handle: unknown) => void;

  constructor(
    protected readonly host: GraphToolHost,
    protected readonly overlay: AnnotationOverlay,
    options: AnnotateToolOptions = {},
  ) {
    this.grab = new HoldToGrab(options);
    this.requestFrame = options.requestFrame ?? ((callback) =>
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(callback)
        : setTimeout(callback, 16));
    this.cancelFrame = options.cancelFrame ?? ((handle) => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle as number);
      else clearTimeout(handle as ReturnType<typeof setTimeout>);
    });
  }

  public setKind(kind: AnnotationToolKind): void {
    this.onPointerCancel();
    this.kind = kind;
  }

  public activate(): void {}

  public deactivate(): void {
    this.gesture = null;
    this.grab.cancel();
    this.hideRing();
    this.overlay.setPreview(null);
    this.overlay.setDraft(null);
    this.overlay.setHighlighted(null);
    this.openedId = null;
    this.overlay.setOpened(null);
    this.host.setCursor(null);
  }

  public handlesTaps(): boolean {
    return true;
  }

  public onPointerDown(pointer: ToolPointer): boolean {
    this.onPointerCancel();
    if (pointer.button !== 0) return false;

    const radius = pointer.pointerType === 'mouse' ? GRAB_RADIUS_MOUSE_PX : GRAB_RADIUS_TOUCH_PX;
    const hit = this.overlay.hitTest(pointer.x, pointer.y, radius);
    const plot = this.host.getRowLayout()?.plot;
    const onPlot = !!plot && inRect(plot, pointer.x, pointer.y);
    if (!hit && !onPlot) return false;

    this.gesture = { down: pointer, hit, moved: false, grabbed: false };
    // Sur le vide, seul le sous-outil « zone » prend la main.
    if (!hit && this.kind !== 'zone') return false;

    this.grab.start(pointer, {
      onGrab: (current) => this.take(current),
      onAbort: () => this.hideRing(),
    });
    if (!HoldToGrab.needsHold(pointer)) return true;

    this.ring.show(pointer.x, pointer.y);
    this.host.overlayRoot.addChild(this.ring.container);
    this.animateRing();
    return false;
  }

  public onPointerMove(pointer: ToolPointer): void {
    const gesture = this.gesture;
    if (!gesture || pointer.pointerId !== gesture.down.pointerId) return;
    if (!gesture.grabbed) {
      const tolerance = pointer.pointerType === 'mouse' ? GRAB_MOUSE_THRESHOLD_PX : GRAB_HOLD_TOLERANCE_PX;
      if (Math.hypot(pointer.x - gesture.down.x, pointer.y - gesture.down.y) > tolerance) {
        gesture.moved = true;
      }
    }
    if (this.grab.move(pointer) === 'grabbed') this.drag(pointer);
  }

  public onPointerUp(pointer: ToolPointer): void {
    const gesture = this.gesture;
    if (!gesture || pointer.pointerId !== gesture.down.pointerId) return;
    if (gesture.grabbed) this.drag(pointer);
    this.gesture = null;
    this.grab.end();
    this.hideRing();

    if (gesture.grabbed) this.drop(gesture, pointer);
    else if (!gesture.moved) this.tap(gesture, pointer);
  }

  public onPointerCancel(): void {
    const gesture = this.gesture;
    this.gesture = null;
    this.grab.cancel();
    this.hideRing();
    // Sans prise en cours, l'aperçu d'un glisser déjà relâché reste en place.
    if (!gesture?.grabbed) return;
    this.overlay.setPreview(null);
    this.overlay.setDraft(null);
    this.overlay.setHighlighted(null);
  }

  public onHover(pointer: ToolPointer | null): void {
    if (this.gesture?.grabbed) return;
    if (!pointer) {
      this.overlay.setHighlighted(null);
      this.openedId = null;
      this.overlay.setOpened(null);
      this.host.setCursor(null);
      return;
    }
    const hit = this.overlay.hitTest(pointer.x, pointer.y, GRAB_RADIUS_MOUSE_PX);
    this.overlay.setHighlighted(hit?.id ?? null);
    if (hit) {
      this.openedId = hit.id;
      this.overlay.setOpened(hit.id);
      this.host.setCursor(hit.part === 'zone-start' || hit.part === 'zone-end' ? 'ew-resize' : 'grab');
      return;
    }
    this.closeOpenedIfAway(pointer);
    const plot = this.host.getRowLayout()?.plot;
    this.host.setCursor(plot && inRect(plot, pointer.x, pointer.y) ? 'crosshair' : null);
  }

  // Le calque est synchronisé par `PixiApp`, l'anneau est en pixels écran.
  public sync(): void {}
  public syncPositions(): void {}

  public destroy(): void {
    this.gesture = null;
    this.grab.cancel();
    this.hideRing();
    this.ring.destroy();
  }

  /** L'infobulle survolée reste ouverte tant que le pointeur va de la pastille à la bulle. */
  private closeOpenedIfAway(pointer: ToolPointer): void {
    const layout = this.openedId ? this.overlay.getLayout(this.openedId) : null;
    if (layout?.kind === 'note' && layout.bubble) {
      const { tip, bubble } = layout;
      const margin = GRAB_RADIUS_MOUSE_PX;
      const corridor = {
        left: Math.min(tip.x, bubble.left) - margin,
        top: Math.min(tip.y, bubble.top) - margin,
        right: Math.max(tip.x, bubble.right) + margin,
        bottom: Math.max(tip.y, bubble.bottom) + margin,
      };
      if (inRect(corridor, pointer.x, pointer.y)) return;
    }
    this.openedId = null;
    this.overlay.setOpened(null);
  }

  private animateRing(): void {
    const step = (): void => {
      this.frame = null;
      if (this.grab.phase !== 'holding') return;
      this.ring.setProgress(this.grab.progress());
      this.host.requestRender();
      this.frame = this.requestFrame(step);
    };
    step();
  }

  private hideRing(): void {
    if (this.frame !== null) this.cancelFrame(this.frame);
    this.frame = null;
    if (!this.ring.container.visible) return;
    this.ring.hide();
    this.host.requestRender();
  }

  /** La cible est prise : la suite du geste appartient à l'outil. */
  private take(pointer: ToolPointer): void {
    const gesture = this.gesture;
    if (!gesture) return;
    this.hideRing();
    if (HoldToGrab.needsHold(pointer)) {
      if (!this.host.takeGesture(pointer.pointerId)) {
        this.gesture = null;
        this.grab.cancel();
        return;
      }
      if (typeof navigator !== 'undefined') navigator.vibrate?.(VIBRATION_MS);
    }
    gesture.grabbed = true;

    const { hit, down } = gesture;
    if (!hit) {
      const plot = this.host.getRowLayout()?.plot;
      if (!plot) return;
      gesture.zone = {
        startX: clamp(down.x, plot.left, plot.right),
        categoryId: this.host.hitTestPlot(down.x, down.y)?.categoryId,
        span: null,
      };
      return;
    }
    const item = this.overlay.getItem(hit.id);
    const layout = this.overlay.getLayout(hit.id);
    if (!item || !layout) return;
    const drag: DragOrigin = { item, part: hit.part };
    if (layout.kind === 'note') {
      drag.tip = layout.tip;
      if (layout.bubble) {
        drag.offset = {
          dx: (layout.bubble.left + layout.bubble.right) / 2 - layout.tip.x,
          dy: (layout.bubble.top + layout.bubble.bottom) / 2 - layout.tip.y,
        };
      }
    }
    gesture.drag = drag;
    this.overlay.setHighlighted(item.id);
  }

  private drag(pointer: ToolPointer): void {
    const gesture = this.gesture;
    if (!gesture) return;
    if (gesture.zone) {
      this.drawZone(gesture.zone, pointer);
      return;
    }
    if (!gesture.drag) return;
    gesture.patch = this.patchFor(gesture.drag, pointer.x - gesture.down.x, pointer.y - gesture.down.y, gesture.down);
    if (gesture.patch) this.overlay.setPreview(gesture.drag.item.id, gesture.patch);
    else this.overlay.setPreview(null);
  }

  private drawZone(zone: NonNullable<Gesture['zone']>, pointer: ToolPointer): void {
    const plot = this.host.getRowLayout()?.plot;
    if (!plot) return;
    const x = clamp(pointer.x, plot.left, plot.right);
    const atMs = this.timeAt(Math.min(zone.startX, x));
    const toMs = this.timeAt(Math.max(zone.startX, x));
    zone.span = Math.abs(x - zone.startX) >= ZONE_MIN_WIDTH_PX && atMs !== null && toMs !== null && atMs < toMs
      ? { atMs, toMs }
      : null;
    this.overlay.setDraft(zone.span && { ...zone.span, categoryId: zone.categoryId });
  }

  /** `null` : rien ne change. */
  private patchFor(
    origin: DragOrigin,
    dx: number,
    dy: number,
    down: ToolPointer,
  ): AnnotationChangeEvent['patch'] | null {
    const { item, part } = origin;
    const plot = this.host.getRowLayout()?.plot;
    if (!plot) return null;
    const stillX = Math.abs(dx) < STILL_PX;
    const still = stillX && Math.abs(dy) < STILL_PX;

    if (part === 'bubble') {
      if (still || !origin.offset) return null;
      return { offset: { dx: Math.round(origin.offset.dx + dx), dy: Math.round(origin.offset.dy + dy) } };
    }

    if (part === 'tip' || part === 'pin') {
      if (still || !origin.tip) return null;
      const x = clamp(origin.tip.x + dx, plot.left, plot.right);
      const y = clamp(origin.tip.y + dy, plot.top, plot.bottom);
      const atMs = this.timeAt(x);
      if (atMs === null) return null;
      const row = this.host.hitTestPlot(x, y);
      if (row) return { atMs, categoryId: row.categoryId, observableName: row.observableName };
      return { atMs, categoryId: null, observableName: null, yRatio: this.yRatio(plot, y) };
    }

    if (stillX || item.toMs === undefined) return null;
    if (part === 'zone') {
      const from = this.host.xToTime(down.x);
      const to = this.host.xToTime(down.x + dx);
      if (from === null || to === null) return null;
      const delta = Math.round(to - from);
      return delta ? { atMs: item.atMs + delta, toMs: item.toMs + delta } : null;
    }

    const startX = this.host.timeToX(item.atMs);
    const endX = this.host.timeToX(item.toMs);
    if (startX === null || endX === null) return null;
    if (part === 'zone-start') {
      const x = Math.min(clamp(startX + dx, plot.left, plot.right), endX - ZONE_MIN_WIDTH_PX);
      const atMs = this.timeAt(x);
      return atMs === null || atMs === item.atMs || atMs >= item.toMs ? null : { atMs };
    }
    const x = Math.max(clamp(endX + dx, plot.left, plot.right), startX + ZONE_MIN_WIDTH_PX);
    const toMs = this.timeAt(x);
    return toMs === null || toMs === item.toMs || toMs <= item.atMs ? null : { toMs };
  }

  private drop(gesture: Gesture, pointer: ToolPointer): void {
    const { zone, drag, patch } = gesture;
    if (zone) {
      if (!zone.span) return;
      this.emitCreate(pointer, {
        kind: 'zone',
        ...zone.span,
        ...(zone.categoryId ? { categoryId: zone.categoryId } : {}),
      });
      return;
    }
    if (!drag) return;
    this.overlay.setHighlighted(null);
    if (patch) this.host.emit('annotationChange', { id: drag.item.id, patch });
  }

  private tap(gesture: Gesture, pointer: ToolPointer): void {
    if (gesture.hit) {
      this.host.emit('annotationTap', {
        id: gesture.hit.id,
        client: { x: pointer.clientX, y: pointer.clientY },
      });
      return;
    }
    if (this.kind !== 'note') return;
    const { x, y } = gesture.down;
    const plot = this.host.getRowLayout()?.plot;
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

  private timeAt(x: number): number | null {
    const ms = this.host.xToTime(x);
    return ms === null || !Number.isFinite(ms) ? null : Math.round(ms);
  }

  private yRatio(plot: Rect, y: number): number {
    return plot.bottom > plot.top ? clamp((y - plot.top) / (plot.bottom - plot.top), 0, 1) : 0;
  }
}
