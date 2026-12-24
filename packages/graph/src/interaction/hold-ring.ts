/**
 * Anneau qui se remplit pendant un appui maintenu, commun aux outils du graphe.
 */
import { Container, Graphics } from 'pixi.js';

export const HOLD_RING_RADIUS_PX = 26;
export const HOLD_RING_WIDTH_PX = 4;
export const HOLD_RING_TRACK_COLOR = '#DCE3EA';
export const HOLD_RING_ACCENT_COLOR = '#1F6FEB';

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
    this.container.position.set(x, y);
    this.container.visible = true;
    this.setProgress(0);
  }

  /** Arc rempli, de 0 à 1, depuis le haut. */
  public setProgress(ratio: number): void {
    const filled = Math.max(0, Math.min(1, ratio));
    this.graphics.clear()
      .circle(0, 0, HOLD_RING_RADIUS_PX)
      .stroke({ color: HOLD_RING_TRACK_COLOR, width: HOLD_RING_WIDTH_PX });
    if (filled === 0) return;
    const start = -Math.PI / 2;
    this.graphics
      .moveTo(0, -HOLD_RING_RADIUS_PX)
      .arc(0, 0, HOLD_RING_RADIUS_PX, start, start + 2 * Math.PI * filled)
      .stroke({ color: HOLD_RING_ACCENT_COLOR, width: HOLD_RING_WIDTH_PX });
  }

  public hide(): void {
    this.container.visible = false;
  }

  public destroy(): void {
    this.container.destroy({ children: true });
  }
}
