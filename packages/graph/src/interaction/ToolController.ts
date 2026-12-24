import type { GraphTool, GraphToolId, ToolPointer } from './types';

/** Champs d'un `PointerEvent` lus par le contrôleur. */
export type ToolPointerEvent = Pick<
  PointerEvent,
  'pointerId' | 'pointerType' | 'clientX' | 'clientY' | 'button' | 'buttons' | 'isPrimary'
>;

export interface ToolControllerDeps {
  getCanvas(): HTMLCanvasElement | null;
  /** Vrai pendant un export : la vue est temporaire, aucun geste d'outil ne commence. */
  isBlocked(): boolean;
  /** Un outil tient le geste : le déplacement du graphe et le clic en cours s'arrêtent. */
  onHeld(): void;
  /** L'outil ne tient plus le geste (relâchement ou annulation). */
  onReleased(): void;
  /** Appui maintenu abandonné : le graphe suit le pointeur depuis cette position. */
  onHoldReleased(clientX: number, clientY: number): void;
}

/** Geste suivi, avec la dernière position du pointeur. */
interface TrackedGesture {
  pointerId: number;
  held: boolean;
  suspended: boolean;
  clientX: number;
  clientY: number;
}

/**
 * Outil actif du graphe et acheminement des gestes.
 *
 * `PixiApp` consulte le contrôleur avant de déplacer le graphe. Le geste suivi
 * est celui du pointeur principal, du premier appui au relâchement ; il est
 * *tenu* quand l'outil l'a pris, et le graphe ne bouge alors plus. En `view`,
 * il n'y a pas d'outil : rien n'est suivi, rien n'est consommé.
 *
 * Échap et la perte du pointeur ne sont écoutés que pendant un geste suivi.
 */
export class ToolController {
  private activeId: GraphToolId = 'view';
  private gesture: TrackedGesture | null = null;
  private removeGestureListeners: (() => void) | null = null;

  constructor(
    private readonly deps: ToolControllerDeps,
    private readonly tools: Partial<Record<GraphToolId, GraphTool>>,
  ) {}

  private get activeTool(): GraphTool | null {
    return this.tools[this.activeId] ?? null;
  }

  public getTool(): GraphToolId {
    return this.activeId;
  }

  public setTool(id: GraphToolId): void {
    if (id === this.activeId) return;
    this.cancelGesture();
    this.activeTool?.deactivate();
    this.activeId = id;
    this.activeTool?.activate();
    this.activeTool?.sync();
  }

  /** Vrai si l'outil tient le geste en cours : le graphe ne se déplace pas. */
  public isHeld(): boolean {
    return this.gesture?.held ?? false;
  }

  /** Vrai pendant un appui maintenu : le graphe ne suit pas encore le pointeur. */
  public isPanSuspended(): boolean {
    return this.gesture?.suspended ?? false;
  }

  /** Voir `GraphToolHost.holdGesture`. */
  public holdGesture(pointerId: number): void {
    if (this.gesture?.pointerId === pointerId) this.gesture.suspended = true;
  }

  /** Voir `GraphToolHost.releaseHold`. */
  public releaseHold(pointerId: number): void {
    const { gesture } = this;
    if (gesture?.pointerId !== pointerId || !gesture.suspended) return;
    gesture.suspended = false;
    if (!gesture.held) this.deps.onHoldReleased(gesture.clientX, gesture.clientY);
  }

  /** Appui. Vrai si l'outil prend le geste. */
  public pointerDown(evt: ToolPointerEvent): boolean {
    // Second doigt, ou autre pointeur : le geste redevient celui du graphe.
    this.cancelGesture();
    const tool = this.activeTool;
    if (!tool || this.deps.isBlocked() || evt.isPrimary === false || evt.button > 0) return false;
    this.gesture = {
      pointerId: evt.pointerId, held: false, suspended: false, clientX: evt.clientX, clientY: evt.clientY,
    };
    this.listenForInterruption(evt.pointerId);
    if (tool.onPointerDown(this.toToolPointer(evt))) this.takeGesture(evt.pointerId);
    return this.isHeld();
  }

  /** Mouvement. Vrai si l'outil tient le geste. */
  public pointerMove(evt: ToolPointerEvent): boolean {
    const { gesture } = this;
    if (gesture) {
      if (gesture.pointerId === evt.pointerId) {
        gesture.clientX = evt.clientX;
        gesture.clientY = evt.clientY;
        this.activeTool?.onPointerMove(this.toToolPointer(evt));
      }
    } else if (evt.pointerType === 'mouse' && !evt.buttons && !this.deps.isBlocked()) {
      this.activeTool?.onHover(this.toToolPointer(evt));
    }
    return this.isHeld();
  }

  /** Relâchement. Vrai si l'outil tenait le geste. */
  public pointerUp(evt: ToolPointerEvent): boolean {
    const held = this.isHeld();
    if (this.gesture?.pointerId === evt.pointerId) {
      // Le geste est clos avant de prévenir l'outil : il peut changer d'outil
      // en réponse sans que ce geste soit vu comme interrompu.
      const tool = this.activeTool;
      this.endGesture();
      tool?.onPointerUp(this.toToolPointer(evt));
    }
    return held;
  }

  /** Le navigateur a repris le pointeur. */
  public pointerCancel(evt: Pick<ToolPointerEvent, 'pointerId'>): void {
    if (this.gesture?.pointerId === evt.pointerId) this.cancelGesture();
  }

  /** Le pointeur a quitté le canevas (jamais pendant une capture). */
  public pointerLeave(evt: Pick<ToolPointerEvent, 'pointerId'>): void {
    this.pointerCancel(evt);
    this.activeTool?.onHover(null);
  }

  /** Voir `GraphToolHost.takeGesture`. */
  public takeGesture(pointerId: number): boolean {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== pointerId) return false;
    if (gesture.held) return true;
    gesture.held = true;
    try {
      this.deps.getCanvas()?.setPointerCapture(pointerId);
    } catch {
      // Pointeur inconnu du navigateur : sans capture, sortir du canevas annule le geste.
    }
    this.deps.onHeld();
    return true;
  }

  /** Interrompt le geste suivi, tenu ou non par l'outil. Sans geste, ne fait rien. */
  public cancelGesture(): void {
    if (!this.gesture) return;
    const tool = this.activeTool;
    this.endGesture();
    tool?.onPointerCancel();
  }

  /** Après un dessin des données. */
  public sync(): void {
    this.activeTool?.sync();
  }

  /** Les positions ont pu changer, sans dessin des données. */
  public syncPositions(): void {
    this.activeTool?.syncPositions();
  }

  public destroy(): void {
    this.cancelGesture();
    this.activeTool?.deactivate();
    this.activeId = 'view';
    for (const tool of Object.values(this.tools)) tool.destroy();
  }

  private endGesture(): void {
    const gesture = this.gesture;
    if (!gesture) return;
    this.gesture = null;
    this.removeGestureListeners?.();
    this.removeGestureListeners = null;
    if (!gesture.held) return;
    const canvas = this.deps.getCanvas();
    if (canvas?.hasPointerCapture(gesture.pointerId)) canvas.releasePointerCapture(gesture.pointerId);
    this.deps.onReleased();
  }

  private listenForInterruption(pointerId: number): void {
    const canvas = this.deps.getCanvas();
    if (!canvas) return;
    const view = canvas.ownerDocument.defaultView;
    const onLostCapture = (evt: PointerEvent) => {
      if (evt.pointerId === pointerId && this.isHeld()) this.cancelGesture();
    };
    const onKeyDown = (evt: KeyboardEvent) => {
      if (evt.key !== 'Escape') return;
      // Échap n'annule que le geste : l'écran ne le reçoit pas.
      if (this.isHeld()) {
        evt.preventDefault();
        evt.stopPropagation();
      }
      this.cancelGesture();
    };
    canvas.addEventListener('lostpointercapture', onLostCapture);
    view?.addEventListener('keydown', onKeyDown, true);
    this.removeGestureListeners = () => {
      canvas.removeEventListener('lostpointercapture', onLostCapture);
      view?.removeEventListener('keydown', onKeyDown, true);
    };
  }

  private toToolPointer(evt: ToolPointerEvent): ToolPointer {
    const rect = this.deps.getCanvas()?.getBoundingClientRect();
    return {
      pointerId: evt.pointerId,
      pointerType: evt.pointerType === 'mouse' || evt.pointerType === 'pen' ? evt.pointerType : 'touch',
      x: evt.clientX - (rect?.left ?? 0),
      y: evt.clientY - (rect?.top ?? 0),
      clientX: evt.clientX,
      clientY: evt.clientY,
      button: evt.button,
    };
  }
}
