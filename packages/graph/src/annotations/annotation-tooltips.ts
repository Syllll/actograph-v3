import {
  TOOLTIP_HIT_RADIUS_MOUSE_PX,
  TOOLTIP_HIT_RADIUS_TOUCH_PX,
} from '../interaction/constants';
import type { AnnotationOverlay } from './AnnotationOverlay';

/**
 * Infobulles des annotations dans Consulter et Ajuster : la pastille s'ouvre au
 * survol et se ferme à la sortie ; un toucher du doigt l'ouvre ou la ferme.
 * L'outil Annoter gère les siennes.
 */
export class AnnotationTooltips {
  /** Pastille sous la souris. */
  private hoveredId: string | null = null;

  constructor(
    private readonly overlay: Pick<AnnotationOverlay, 'hitTestPin' | 'getOpened' | 'setOpened'>,
  ) {}

  /** Souris sans bouton enfoncé, en pixels écran ; `null` : hors du canevas. */
  public hover(point: { x: number; y: number } | null): void {
    const id = point && this.overlay.hitTestPin(point.x, point.y, TOOLTIP_HIT_RADIUS_MOUSE_PX);
    if (id === this.hoveredId) return;
    const left = this.hoveredId;
    this.hoveredId = id;
    if (id) this.overlay.setOpened(id);
    else if (this.overlay.getOpened() === left) this.overlay.setOpened(null);
  }

  /**
   * Toucher. Vrai s'il vise une pastille : il est alors consommé. À la souris,
   * le survol l'a déjà ouverte : elle le reste.
   */
  public toggle(point: { x: number; y: number }, pointerType: string): boolean {
    const mouse = pointerType === 'mouse';
    const radius = mouse ? TOOLTIP_HIT_RADIUS_MOUSE_PX : TOOLTIP_HIT_RADIUS_TOUCH_PX;
    const id = this.overlay.hitTestPin(point.x, point.y, radius);
    if (!id) return false;
    this.overlay.setOpened(!mouse && this.overlay.getOpened() === id ? null : id);
    return true;
  }

  /** Changement d'outil. */
  public close(): void {
    this.hoveredId = null;
    this.overlay.setOpened(null);
  }
}
