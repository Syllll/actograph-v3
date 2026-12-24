import { HoldRing } from './hold-ring';
import type { GraphToolHost, ToolPointer } from './types';

/** Double impulsion courte : la cible est prise. */
const GRAB_VIBRATION_MS = [15, 40, 15];
const BOUNCE_MS = 180;

/** Images d'animation et horloge, injectables pour les tests. */
export interface FrameOptions {
  requestFrame?: (callback: () => void) => unknown;
  cancelFrame?: (handle: unknown) => void;
  now?: () => number;
}

/**
 * Ce que l'utilisateur perçoit d'un appui maintenu : le graphe s'immobilise,
 * l'anneau se remplit, passe au vert à la prise (avec une vibration), puis suit
 * le pointeur jusqu'au relâchement.
 */
export class HoldFeedback {
  private readonly ring = new HoldRing();
  private readonly requestFrame: (callback: () => void) => unknown;
  private readonly cancelFrame: (handle: unknown) => void;
  private readonly now: () => number;
  private frame: unknown = null;
  private pointerId: number | null = null;

  constructor(
    private readonly host: Pick<
      GraphToolHost, 'overlayRoot' | 'requestRender' | 'holdGesture' | 'releaseHold'
    >,
    options: FrameOptions = {},
  ) {
    this.requestFrame = options.requestFrame ?? ((callback) =>
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(callback)
        : setTimeout(callback, 16));
    this.cancelFrame = options.cancelFrame ?? ((handle) => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle as number);
      else clearTimeout(handle as ReturnType<typeof setTimeout>);
    });
    this.now = options.now ?? (() => Date.now());
  }

  /** Début de l'appui. `progress` donne son avancement, de 0 à 1. */
  public start(pointer: ToolPointer, progress: () => number): void {
    this.stop();
    this.pointerId = pointer.pointerId;
    this.host.holdGesture(pointer.pointerId);
    this.ring.show(pointer.x, pointer.y);
    // En dernier : l'anneau reste au-dessus des autres calques d'outil.
    this.host.overlayRoot.addChild(this.ring.container);
    this.animate(() => {
      this.ring.setProgress(progress());
      return true;
    });
  }

  /** La cible est prise. */
  public grab(pointer: ToolPointer): void {
    this.ring.moveTo(pointer.x, pointer.y);
    this.ring.setGrabbed();
    if (typeof navigator !== 'undefined') navigator.vibrate?.(GRAB_VIBRATION_MS);
    const startedAt = this.now();
    this.animate(() => {
      const ratio = (this.now() - startedAt) / BOUNCE_MS;
      this.ring.setBounce(ratio);
      return ratio < 1;
    });
  }

  public moveTo(x: number, y: number): void {
    if (this.pointerId === null) return;
    this.ring.moveTo(x, y);
    this.host.requestRender();
  }

  /** Relâchement, abandon ou interruption. */
  public stop(): void {
    this.cancelAnimation();
    if (this.pointerId === null) return;
    this.host.releaseHold(this.pointerId);
    this.pointerId = null;
    this.ring.hide();
    this.host.requestRender();
  }

  public destroy(): void {
    this.stop();
    this.ring.destroy();
  }

  /** Appelle `step` maintenant puis à chaque image, tant qu'il rend vrai. */
  private animate(step: () => boolean): void {
    this.cancelAnimation();
    const run = (): void => {
      this.frame = null;
      const again = step();
      this.host.requestRender();
      if (again) this.frame = this.requestFrame(run);
    };
    run();
  }

  private cancelAnimation(): void {
    if (this.frame !== null) this.cancelFrame(this.frame);
    this.frame = null;
  }
}
