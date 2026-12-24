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
import { GRAB_HOLD_MS, GRAB_HOLD_TOLERANCE_PX, GRAB_MOUSE_THRESHOLD_PX } from './constants';
import type { ToolPointer } from './types';

export interface HoldToGrabOptions {
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface HoldToGrabCallbacks {
  /** La cible est prise : la suite du geste appartient à l'outil. */
  onGrab(pointer: ToolPointer): void;
  /** Le doigt a bougé avant la fin de l'appui : c'est un déplacement du graphe. */
  onAbort(): void;
}

/** Appui en attente de prise. */
interface Press {
  origin: ToolPointer;
  last: ToolPointer;
  startedAt: number;
  /** Minuterie de l'appui maintenu, `null` à la souris. */
  timer: unknown;
  callbacks: HoldToGrabCallbacks;
}

/** Vrai si la prise passe par un appui maintenu (doigt, stylet). */
export function needsHold(pointer: Pick<ToolPointer, 'pointerType'>): boolean {
  return pointer.pointerType !== 'mouse';
}

/** Vrai si le pointeur s'est trop éloigné du point d'appui pour que ce soit encore un toucher. */
export function hasLeftPress(origin: ToolPointer, pointer: ToolPointer): boolean {
  const tolerance = needsHold(origin) ? GRAB_HOLD_TOLERANCE_PX : GRAB_MOUSE_THRESHOLD_PX;
  return Math.hypot(pointer.x - origin.x, pointer.y - origin.y) > tolerance;
}

export class HoldToGrab {
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private press: Press | null = null;

  constructor(options: HoldToGrabOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  /** Appui sur une cible. */
  public start(pointer: ToolPointer, callbacks: HoldToGrabCallbacks): void {
    this.cancel();
    const press: Press = { origin: pointer, last: pointer, startedAt: this.now(), timer: null, callbacks };
    this.press = press;
    if (needsHold(pointer)) press.timer = this.setTimer(() => this.grab(), GRAB_HOLD_MS);
  }

  /** Mouvement avant la prise : elle se fait (souris), ou l'appui est abandonné (doigt). */
  public move(pointer: ToolPointer): void {
    const { press } = this;
    if (!press) return;
    press.last = pointer;
    if (!hasLeftPress(press.origin, pointer)) return;
    if (needsHold(press.origin)) {
      this.cancel();
      press.callbacks.onAbort();
    } else {
      this.grab();
    }
  }

  /** Avancement de l'appui maintenu, de 0 à 1 (anneau qui se remplit). 0 hors appui maintenu. */
  public progress(): number {
    const { press } = this;
    if (!press || !needsHold(press.origin)) return 0;
    return Math.max(0, Math.min(1, (this.now() - press.startedAt) / GRAB_HOLD_MS));
  }

  /** Relâchement ou interruption : l'appui est oublié. */
  public cancel(): void {
    const { press } = this;
    this.press = null;
    if (press && press.timer !== null) this.clearTimer(press.timer);
  }

  private grab(): void {
    const { press } = this;
    this.cancel();
    press?.callbacks.onGrab(press.last);
  }
}
