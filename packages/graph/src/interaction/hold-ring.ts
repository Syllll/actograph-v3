/**
 * Anneau qui se remplit pendant un appui maintenu, commun aux outils du graphe.
 */
import { Container, Graphics } from 'pixi.js';

export const HOLD_RING_WIDTH_PX = 5;
/** Bord extérieur à 52 px du centre : l'anneau (104 px) dépasse du doigt. */
export const HOLD_RING_OUTER_RADIUS_PX = 52;
export const HOLD_RING_RADIUS_PX = HOLD_RING_OUTER_RADIUS_PX - HOLD_RING_WIDTH_PX / 2;
export const HOLD_RING_TRACK_COLOR = '#DCE3EA';
export const HOLD_RING_ACCENT_COLOR = '#1F6FEB';
export const HOLD_RING_GRABBED_COLOR = '#1A9E4B';
/** Agrandissement au plus fort du rebond qui marque la prise. */
const BOUNCE_SCALE = 0.12;

export class HoldRing {
  readonly container: Container;
  private readonly graphics: Graphics;

  constructor() {
    this.container = new Container();
    this.container.eventMode = 'none';
    this.container.visible = false;
    this.graphics = new Graphics();
    this.container.addChild(this.graphics);
  }

  /** Anneau vide en (x, y). */
  public show(x: number, y: number): void {
    this.container.scale.set(1);
    this.moveTo(x, y);
    this.container.visible = true;
    this.setProgress(0);
  }

  public moveTo(x: number, y: number): void {
    this.container.position.set(x, y);
  }

  /** Arc rempli, de 0 à 1, depuis le haut. */
  public setProgress(ratio: number): void {
    const filled = Math.max(0, Math.min(1, ratio));
    this.drawCircle(HOLD_RING_TRACK_COLOR);
    if (filled === 0) return;
    const start = -Math.PI / 2;
    this.graphics
      .moveTo(0, -HOLD_RING_RADIUS_PX)
      .arc(0, 0, HOLD_RING_RADIUS_PX, start, start + 2 * Math.PI * filled)
      .stroke({ color: HOLD_RING_ACCENT_COLOR, width: HOLD_RING_WIDTH_PX });
  }

  /** Cible prise : anneau plein et vert. */
  public setGrabbed(): void {
    this.drawCircle(HOLD_RING_GRABBED_COLOR);
  }

  /** Rebond de la prise, de 0 (début) à 1 (retour à la taille normale). */
  public setBounce(ratio: number): void {
    const phase = Math.max(0, Math.min(1, ratio));
    this.container.scale.set(phase === 1 ? 1 : 1 + BOUNCE_SCALE * Math.sin(Math.PI * phase));
  }

  public hide(): void {
    this.container.visible = false;
  }

  public destroy(): void {
    this.container.destroy({ children: true });
  }

  private drawCircle(color: string): void {
    this.graphics.clear()
      .circle(0, 0, HOLD_RING_RADIUS_PX)
      .stroke({ color, width: HOLD_RING_WIDTH_PX });
  }
}
