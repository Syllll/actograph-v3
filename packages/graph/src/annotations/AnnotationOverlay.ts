import { Container } from 'pixi.js';
import type { ResolvedAnnotation } from '@actograph/core';
import type { AnnotationChangeEvent, GraphToolHost } from '../interaction/types';

/** Partie d'une annotation sous le pointeur. */
export interface AnnotationHit {
  id: string;
  part: 'bubble' | 'tip' | 'pin' | 'zone' | 'zone-start' | 'zone-end';
}

/**
 * Calque écran des annotations (bulles avec flèche, zones, pastilles), dans
 * `overlayRoot`. Dessiné avec `Graphics` et `Text` seulement, pour l'export SVG.
 *
 * Contrat : voir `docs/plans/20261224-ajuster-annoter-graphe.md`, sections 3.6 et 5.2.
 */
export class AnnotationOverlay {
  readonly container: Container;

  constructor(protected readonly host: GraphToolHost) {
    this.container = new Container();
    this.container.eventMode = 'none';
  }

  public setItems(_items: ResolvedAnnotation[]): void {}
  public setVisible(_visible: boolean): void {}
  /** Faux : graphe non interactif, les infobulles sont dessinées en bulles. */
  public setInteractive(_interactive: boolean): void {}
  /** Export : infobulles en bulles, ni pastille, ni surbrillance, ni aperçu. */
  public setExportMode(_exporting: boolean): void {}
  /** Note en infobulle dont le texte est montré (survol ou toucher). */
  public setOpened(_id: string | null): void {}
  public setHighlighted(_id: string | null): void {}
  /** Aperçu d'un glisser : l'annotation est dessinée avec ce patch, sans changer les données. */
  public setPreview(_id: string | null, _patch?: AnnotationChangeEvent['patch']): void {}
  /** Ébauche d'une zone en cours de tracé. */
  public setDraft(_draft: { atMs: number; toMs: number; categoryId?: string } | null): void {}
  public hitTest(_x: number, _y: number, _radius: number): AnnotationHit | null {
    return null;
  }
  /** Après un dessin de scène. */
  public sync(): void {}
  /** Après une reprojection. */
  public syncPositions(): void {}
  public destroy(): void {
    this.container.destroy({ children: true });
  }
}
