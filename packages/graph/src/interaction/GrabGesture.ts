import { HoldFeedback, type FrameOptions } from './hold-feedback';
import { HoldToGrab, hasLeftPress, needsHold, type HoldToGrabOptions } from './hold-to-grab';
import type { GraphToolHost, ToolPointer } from './types';

export type GrabGestureOptions = HoldToGrabOptions & FrameOptions;

/** Ce qu'un outil fait d'un geste. `Target` : ce qui est sous le point d'appui. */
export interface GrabGestureCallbacks<Target> {
  /**
   * La cible est prise ; le déplacement se compte depuis `origin`. Faux si elle
   * ne se prend plus (la vue a changé pendant l'appui) : le geste est abandonné.
   */
  onGrab(target: Target, origin: ToolPointer): boolean;
  /** Après la prise, puis à chaque mouvement et au relâchement. */
  onDrag(pointer: ToolPointer): void;
  /** Relâchement après une prise. */
  onDrop(pointer: ToolPointer): void;
  /** Relâchement sans prise ni déplacement. `down` : point d'appui. */
  onTap(target: Target, down: ToolPointer, pointer: ToolPointer): void;
  /** Geste interrompu, ou appui maintenu abandonné. `grabbed` : la cible était prise. */
  onCancel(grabbed: boolean): void;
}

interface Current<Target> {
  target: Target;
  down: ToolPointer;
  /** Le pointeur a trop bougé pour un toucher. */
  moved: boolean;
  grabbed: boolean;
}

/**
 * Geste d'un outil sur le graphe, de l'appui au relâchement : toucher, ou prise
 * en main d'une cible puis glisser. À la souris, la cible reste sous le point
 * d'appui ; au doigt, le tremblement de l'appui maintenu ne compte pas.
 */
export class GrabGesture<Target> {
  private current: Current<Target> | null = null;
  private readonly hold: HoldToGrab;
  private readonly feedback: HoldFeedback;

  constructor(
    private readonly host: GraphToolHost,
    private readonly callbacks: GrabGestureCallbacks<Target>,
    options: GrabGestureOptions = {},
  ) {
    this.hold = new HoldToGrab(options);
    this.feedback = new HoldFeedback(host, options);
  }

  public get active(): boolean {
    return this.current !== null;
  }

  /** Appui. Vrai si l'outil prend le geste tout de suite (souris sur une cible saisissable). */
  public start(pointer: ToolPointer, target: Target, grabbable: boolean): boolean {
    this.cancel();
    this.current = { target, down: pointer, moved: false, grabbed: false };
    if (!grabbable) return false;
    this.hold.start(pointer, {
      onGrab: (current) => this.grab(current),
      onAbort: () => this.cancel(),
    });
    if (!needsHold(pointer)) return true;
    this.feedback.start(pointer, () => this.hold.progress());
    return false;
  }

  public move(pointer: ToolPointer): void {
    const current = this.follow(pointer);
    if (!current) return;
    if (current.grabbed) {
      this.feedback.moveTo(pointer.x, pointer.y);
      this.callbacks.onDrag(pointer);
      return;
    }
    if (hasLeftPress(current.down, pointer)) current.moved = true;
    this.hold.move(pointer);
  }

  public end(pointer: ToolPointer): void {
    const current = this.follow(pointer);
    if (!current) return;
    if (current.grabbed) this.callbacks.onDrag(pointer);
    this.reset();
    if (current.grabbed) this.callbacks.onDrop(pointer);
    else if (!current.moved) this.callbacks.onTap(current.target, current.down, pointer);
  }

  /** Interrompt le geste. Sans geste, ne fait rien. */
  public cancel(): void {
    const { current } = this;
    if (!current) return;
    this.reset();
    this.callbacks.onCancel(current.grabbed);
  }

  public destroy(): void {
    this.current = null;
    this.hold.cancel();
    this.feedback.destroy();
  }

  /** Le geste en cours, si c'est celui de ce pointeur. */
  private follow(pointer: ToolPointer): Current<Target> | null {
    return this.current?.down.pointerId === pointer.pointerId ? this.current : null;
  }

  private grab(pointer: ToolPointer): void {
    const { current } = this;
    if (!current) return;
    const held = needsHold(pointer);
    current.grabbed = this.callbacks.onGrab(current.target, held ? pointer : current.down);
    if (!current.grabbed || (held && !this.host.takeGesture(pointer.pointerId))) {
      this.cancel();
      return;
    }
    if (held) this.feedback.grab(pointer);
    this.callbacks.onDrag(pointer);
  }

  private reset(): void {
    this.current = null;
    this.hold.cancel();
    this.feedback.stop();
  }
}
