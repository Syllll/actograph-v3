import { Container } from 'pixi.js';
import type { IReading } from '@actograph/core';
import type { GraphToolHost } from '../interaction/types';

/**
 * Tracé « Avant ajustement » : les relevés d'origine en pointillé, par-dessus
 * le graphe. Calque écran, jamais exporté.
 */
export class GhostOverlay {
  readonly container: Container;

  constructor(protected readonly host: GraphToolHost) {
    this.container = new Container();
    this.container.eventMode = 'none';
  }

  /** `null` : rien à montrer. */
  public setReadings(_readings: IReading[] | null): void {}
  public sync(): void {}
  public syncPositions(): void {}
  public destroy(): void {
    this.container.destroy({ children: true });
  }
}
