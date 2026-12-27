import { Container, Graphics, Text } from 'pixi.js';
import type { GraphFriezeLabelMode } from '@actograph/core';
import { measureAxisTextWidth } from '../utils/text-metrics.utils';
import {
  FRIEZE_LABEL_OUTSIDE_COLOR,
  layoutFriezeLabels,
  type FriezeLabelBox,
  type FriezeLabelCandidate,
  type FriezeLabelPlacement,
} from '../utils/frieze-label-layout.utils';

const FONT_FAMILY = 'Arial';
/** Fond blanc semi-opaque derrière une étiquette déportée ou de trait vertical. */
export const FRIEZE_LABEL_BACKDROP = { color: '#ffffff', alpha: 0.85, padding: 2 } as const;

export interface FriezeLabelOverlayProjectors {
  worldToOverlay: (p: { x: number; y: number }) => { x: number; y: number };
  /**
   * Bornes utiles en px overlay : bord gauche du tracé (axe Y), fin de la
   * plage visible ou du tracé, hauteur de l'écran et ligne de l'axe X.
   * `null` sans scène.
   */
  getBounds: () => { minX: number; maxX: number; minY: number; maxY: number; axisY?: number } | null;
}

/**
 * Étiquettes des états dans les frises et des traits verticaux, en espace écran (dans `overlayRoot`,
 * comme `AxisLabelOverlay`) : taille de police fixe quel que soit le zoom,
 * positions recalculées à chaque reprojection (pan, zoom, étirement), sans
 * boucle propre. Les `Text` sont réutilisés d'une passe à l'autre.
 */
export class FriezeLabelOverlay {
  readonly container: Container;
  private readonly backdrops: Graphics;
  private readonly leaders: Graphics;
  private readonly texts: Text[] = [];
  private projectors: FriezeLabelOverlayProjectors | null = null;
  private candidates: FriezeLabelCandidate[] = [];
  private mode: GraphFriezeLabelMode = 'off';
  private fontSize = 12;
  private readonly widthCache = new Map<string, number>();
  private lastPlacements: FriezeLabelPlacement[] = [];

  constructor() {
    this.container = new Container();
    this.container.eventMode = 'none';
    // Fonds d'abord : un trait vertical ou de rappel ne barre pas le texte.
    this.backdrops = new Graphics();
    this.backdrops.eventMode = 'none';
    this.container.addChild(this.backdrops);
    this.leaders = new Graphics();
    this.leaders.eventMode = 'none';
    this.container.addChild(this.leaders);
  }

  public setProjectors(projectors: FriezeLabelOverlayProjectors): void {
    this.projectors = projectors;
  }

  /**
   * Nouvelle scène : états candidats (monde), mode et taille de police.
   * `recreate` libère les `Text` (textures GPU périmées après un resize ou
   * une restauration du contexte WebGL), comme pour `AxisLabelOverlay`.
   */
  public sync(
    candidates: FriezeLabelCandidate[],
    options: { mode: GraphFriezeLabelMode; fontSize: number; recreate?: boolean },
  ): void {
    if (options.fontSize !== this.fontSize) this.widthCache.clear();
    if (options.recreate) this.releaseTexts();
    this.mode = options.mode;
    this.fontSize = options.fontSize;
    this.candidates = options.mode === 'off' ? [] : candidates;
    this.syncPositions();
  }

  /** Reprojection après pan, zoom ou redimensionnement : même scène. */
  public syncPositions(): void {
    if (this.mode === 'off' || this.candidates.length === 0 || !this.projectors) {
      this.apply([]);
      return;
    }
    const bounds = this.projectors.getBounds();
    if (!bounds) {
      this.apply([]);
      return;
    }
    const boxes = this.projectBoxes(bounds);
    this.apply(layoutFriezeLabels(boxes, {
      mode: this.mode,
      fontSize: this.fontSize,
      ...bounds,
    }));
  }

  /** Placements de la dernière passe (tests, diagnostic). */
  public getPlacements(): ReadonlyArray<FriezeLabelPlacement> {
    return this.lastPlacements;
  }

  public clear(): void {
    this.candidates = [];
    this.apply([]);
  }

  public destroy(): void {
    this.candidates = [];
    this.lastPlacements = [];
    this.texts.length = 0;
    this.container.destroy({ children: true });
  }

  private releaseTexts(): void {
    for (const text of this.texts) {
      this.container.removeChild(text);
      text.destroy();
    }
    this.texts.length = 0;
  }

  private measure(text: string): number {
    let width = this.widthCache.get(text);
    if (width === undefined) {
      width = measureAxisTextWidth(text, this.fontSize, FONT_FAMILY);
      this.widthCache.set(text, width);
    }
    return width;
  }

  /**
   * Projection affine monde → overlay (le viewport ne fait que translater et
   * mettre à l'échelle) : trois projections par passe, pas une par état.
   */
  private projectBoxes(bounds: { minX: number; maxX: number; minY: number; maxY: number }): FriezeLabelBox[] {
    const project = this.projectors!.worldToOverlay;
    const origin = project({ x: 0, y: 0 });
    const unitX = project({ x: 1, y: 0 });
    const unitY = project({ x: 0, y: 1 });
    const scaleX = unitX.x - origin.x;
    const scaleY = unitY.y - origin.y;
    if (![origin.x, origin.y, scaleX, scaleY].every(Number.isFinite)) return [];

    const boxes: FriezeLabelBox[] = [];
    for (const candidate of this.candidates) {
      const a = origin.x + candidate.x1 * scaleX;
      const b = origin.x + candidate.x2 * scaleX;
      const left = Math.min(a, b);
      const right = Math.max(a, b);
      if (right < bounds.minX || left > bounds.maxX) continue;
      const c = origin.y + candidate.top * scaleY;
      const d = origin.y + candidate.bottom * scaleY;
      const top = Math.min(c, d);
      const bottom = Math.max(c, d);
      if (bottom < bounds.minY || top > bounds.maxY) continue;
      boxes.push({
        id: candidate.id,
        text: candidate.text,
        textWidth: this.measure(candidate.text),
        left, right, top, bottom,
        background: candidate.background,
        ...(candidate.kind ? { kind: candidate.kind } : {}),
      });
    }
    return boxes;
  }

  private apply(placements: FriezeLabelPlacement[]): void {
    this.lastPlacements = placements;
    this.backdrops.clear();
    let hasBackdrop = false;
    const textHeight = this.fontSize * 1.2;
    for (const placement of placements) {
      if (placement.placement === 'inside') continue;
      const width = this.measure(placement.text) + 2 * FRIEZE_LABEL_BACKDROP.padding;
      this.backdrops.rect(placement.x - width / 2, placement.y - textHeight / 2, width, textHeight);
      hasBackdrop = true;
    }
    if (hasBackdrop) {
      this.backdrops.fill({ color: FRIEZE_LABEL_BACKDROP.color, alpha: FRIEZE_LABEL_BACKDROP.alpha });
    }
    this.leaders.clear();
    let hasLeader = false;
    for (const placement of placements) {
      if (!placement.leader) continue;
      this.leaders.moveTo(placement.leader.x1, placement.leader.y1)
        .lineTo(placement.leader.x2, placement.leader.y2);
      hasLeader = true;
    }
    if (hasLeader) this.leaders.stroke({ color: FRIEZE_LABEL_OUTSIDE_COLOR, width: 1 });

    while (this.texts.length < placements.length) {
      const text = new Text({
        text: '',
        style: { fontSize: this.fontSize, fontFamily: FONT_FAMILY, fill: '#000000' },
      });
      text.eventMode = 'none';
      text.anchor.set(0.5, 0.5);
      text.roundPixels = true; // net, comme les libellés d'axe
      this.texts.push(text);
      this.container.addChild(text);
    }
    // Pool borné : au-delà d'une marge, les Text en trop sont libérés.
    const keep = placements.length + 32;
    while (this.texts.length > keep) {
      const extra = this.texts.pop()!;
      this.container.removeChild(extra);
      extra.destroy();
    }
    this.texts.forEach((text, index) => {
      const placement = placements[index];
      if (!placement) {
        text.visible = false;
        return;
      }
      if (text.text !== placement.text) text.text = placement.text;
      if (text.style.fontSize !== this.fontSize) text.style.fontSize = this.fontSize;
      if (text.style.fill !== placement.fill) text.style.fill = placement.fill;
      text.x = placement.x;
      text.y = placement.y;
      text.visible = true;
    });
  }
}
