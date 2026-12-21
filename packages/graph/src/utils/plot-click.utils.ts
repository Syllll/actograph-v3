/**
 * Distinction entre un clic simple et un geste de navigation (pan, pinch) sur
 * le canvas du graphe. Pur et sans DOM : PixiApp lui passe les champs utiles
 * des PointerEvent.
 */

/** Déplacement maximal (px écran) entre l'appui et le relâchement d'un clic. */
export const PLOT_CLICK_MAX_MOVE_PX = 4;

export interface PlotClickPointer {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  /** Bouton de la souris (0 = principal) ; ignoré hors souris. */
  button?: number;
  /** Faux pour un second doigt : le geste devient un pinch. */
  isPrimary?: boolean;
}

export class PlotClickTracker {
  private candidate: { pointerId: number; x: number; y: number } | null = null;

  /** Appui : un clic candidat, sauf bouton secondaire ou second pointeur. */
  down(pointer: PlotClickPointer): void {
    if (pointer.isPrimary === false) {
      this.cancel();
      return;
    }
    if (pointer.pointerType === 'mouse' && pointer.button !== undefined && pointer.button !== 0) {
      this.cancel();
      return;
    }
    this.candidate = { pointerId: pointer.pointerId, x: pointer.clientX, y: pointer.clientY };
  }

  /** Mouvement : au-delà du seuil, le geste est un glissement (pan). */
  move(pointer: PlotClickPointer): void {
    const candidate = this.candidate;
    if (!candidate || candidate.pointerId !== pointer.pointerId) return;
    if (Math.hypot(pointer.clientX - candidate.x, pointer.clientY - candidate.y) > PLOT_CLICK_MAX_MOVE_PX) {
      this.candidate = null;
    }
  }

  /** Pinch, sortie du canvas, pointercancel : plus de clic possible. */
  cancel(): void {
    this.candidate = null;
  }

  /** Relâchement : position du clic, ou `null` si le geste n'en était pas un. */
  up(pointer: PlotClickPointer): { clientX: number; clientY: number } | null {
    const candidate = this.candidate;
    this.candidate = null;
    if (!candidate || candidate.pointerId !== pointer.pointerId) return null;
    if (Math.hypot(pointer.clientX - candidate.x, pointer.clientY - candidate.y) > PLOT_CLICK_MAX_MOVE_PX) {
      return null;
    }
    return { clientX: pointer.clientX, clientY: pointer.clientY };
  }

  get pending(): boolean {
    return this.candidate !== null;
  }
}
