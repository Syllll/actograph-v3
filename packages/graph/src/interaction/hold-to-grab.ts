/**
 * Prise en main d'une cible du graphe.
 *
 * Au doigt et au stylet, il faut maintenir l'appui sans bouger : un simple
 * balayage déplace le graphe et ne modifie rien. À la souris, le survol
 * montre déjà la cible : elle est prise dès que le pointeur a bougé de
 * quelques pixels, bouton enfoncé.
 *
 * Module pur (ni Pixi ni DOM) : la minuterie est injectable pour les tests.
 */
import {
  GRAB_HOLD_MS,
  GRAB_HOLD_TOLERANCE_PX,
  GRAB_MOUSE_THRESHOLD_PX,
  type ToolPointer,
} from './types';

export type GrabPhase = 'idle' | 'holding' | 'grabbed';
/** Issue d'un geste au relâchement. */
export type GrabOutcome = 'tap' | 'drop' | 'none';

export interface HoldToGrabOptions {
  holdMs?: number;
  tolerancePx?: number;
  mouseThresholdPx?: number;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface HoldToGrabCallbacks {
  /** La cible est prise : la suite du geste appartient à l'outil. */
  onGrab(pointer: ToolPointer): void;
  /** Le doigt a bougé avant la fin de l'appui : c'est un déplacement du graphe. */
  onAbort?(): void;
}

export class HoldToGrab {
  private readonly holdMs: number;
  private readonly tolerancePx: number;
  private readonly mouseThresholdPx: number;
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  private currentPhase: GrabPhase = 'idle';
  private origin: ToolPointer | null = null;
  private last: ToolPointer | null = null;
  private startedAt = 0;
  private timer: unknown = null;
  private callbacks: HoldToGrabCallbacks | null = null;

  constructor(options: HoldToGrabOptions = {}) {
    this.holdMs = options.holdMs ?? GRAB_HOLD_MS;
    this.tolerancePx = options.tolerancePx ?? GRAB_HOLD_TOLERANCE_PX;
    this.mouseThresholdPx = options.mouseThresholdPx ?? GRAB_MOUSE_THRESHOLD_PX;
    this.now = options.now ?? (() => Date.now());
    this.setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  get phase(): GrabPhase {
    return this.currentPhase;
  }

  /** Vrai si la prise passe par un appui maintenu (doigt, stylet). */
  static needsHold(pointer: Pick<ToolPointer, 'pointerType'>): boolean {
    return pointer.pointerType !== 'mouse';
  }

  /** Appui sur une cible. */
  start(pointer: ToolPointer, callbacks: HoldToGrabCallbacks): void {
    this.cancel();
    this.currentPhase = 'holding';
    this.origin = pointer;
    this.last = pointer;
    this.startedAt = this.now();
    this.callbacks = callbacks;
    if (HoldToGrab.needsHold(pointer)) {
      this.timer = this.setTimer(() => {
        this.timer = null;
        if (this.currentPhase === 'holding') this.grab();
      }, this.holdMs);
    }
  }

  /** Mouvement du pointeur. Rend la phase qui en résulte. */
  move(pointer: ToolPointer): GrabPhase {
    if (this.currentPhase !== 'holding' || !this.origin) {
      if (this.currentPhase === 'grabbed') this.last = pointer;
      return this.currentPhase;
    }
    this.last = pointer;
    const distance = Math.hypot(pointer.x - this.origin.x, pointer.y - this.origin.y);
    if (HoldToGrab.needsHold(this.origin)) {
      if (distance > this.tolerancePx) {
        const callbacks = this.callbacks;
        this.reset();
        callbacks?.onAbort?.();
      }
    } else if (distance > this.mouseThresholdPx) {
      this.grab();
    }
    return this.currentPhase;
  }

  /** Avancement de l'appui maintenu, de 0 à 1 (anneau qui se remplit). 0 hors appui maintenu. */
  progress(): number {
    if (this.currentPhase !== 'holding' || !this.origin || !HoldToGrab.needsHold(this.origin)) return 0;
    return Math.max(0, Math.min(1, (this.now() - this.startedAt) / this.holdMs));
  }

  /** Relâchement : `tap` sans prise, `drop` après une prise, `none` sinon. */
  end(): GrabOutcome {
    const phase = this.currentPhase;
    this.reset();
    if (phase === 'grabbed') return 'drop';
    return phase === 'holding' ? 'tap' : 'none';
  }

  /** Geste interrompu (second doigt, Échap, perte du pointeur). */
  cancel(): void {
    this.reset();
  }

  private grab(): void {
    this.currentPhase = 'grabbed';
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
    if (this.last) this.callbacks?.onGrab(this.last);
  }

  private reset(): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.currentPhase = 'idle';
    this.origin = null;
    this.last = null;
    this.callbacks = null;
  }
}
