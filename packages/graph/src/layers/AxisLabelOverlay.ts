import { Container, Text, type TextStyleFontStyle, type TextStyleFontWeight } from 'pixi.js';
import { selectNonOverlappingLabels, rotatedLabelBounds, resolveAutomaticLabelAngle } from '../utils/axis-label-layout.utils';

export type AxisLabelKind = 'x-tick' | 'y-tick' | 'y-group-title' | 'format-mention';

export type AxisLabelDescriptor = {
  id: string;
  text: string;
  /** Position monde (espace plot ; reprojetée via worldToOverlay). */
  worldX: number;
  worldY: number;
  angleDeg: number;
  anchorX: number;
  anchorY: number;
  fontSize: number;
  fontFamily: string;
  fill: string;
  fontWeight?: string;
  fontStyle?: string;
  kind: AxisLabelKind;
  /** Largeur horizontale estimée pour l'anti-collision des ticks X. */
  labelWidth?: number;
  /** Resolve from all projected tick candidates before hiding collisions. */
  automaticOrientation?: boolean;
  /** Rang d'éclaircissage des ticks X (voir selectNonOverlappingLabels). */
  priority?: number;
};

export interface AxisLabelOverlayProjectors {
  worldToOverlay: (p: { x: number; y: number }) => { x: number; y: number };
}

export class AxisLabelOverlay {
  readonly container: Container;
  private worldToOverlay: AxisLabelOverlayProjectors['worldToOverlay'] | null = null;
  private readonly labelById = new Map<string, Text>();
  private lastDescriptors: AxisLabelDescriptor[] = [];
  private viewportWidth = 0;

  constructor() {
    this.container = new Container();
    this.container.eventMode = 'none';
  }

  public setProjectors(projectors: AxisLabelOverlayProjectors): void {
    this.worldToOverlay = projectors.worldToOverlay;
  }

  public setViewportSize(width: number): void {
    this.viewportWidth = width;
  }

  public sync(
    descriptors: AxisLabelDescriptor[],
    options?: { recreate?: boolean },
  ): void {
    this.lastDescriptors = descriptors;
    this.applyDescriptors(descriptors, { recreate: options?.recreate ?? false });
  }

  public syncPositions(): void {
    this.applyDescriptors(this.lastDescriptors, { recreate: false });
  }

  public clear(): void {
    this.clearLabels();
    this.lastDescriptors = [];
  }

  public destroy(): void {
    this.clearLabels();
    this.container.destroy({ children: true });
  }

  private clearLabels(): void {
    for (const text of this.labelById.values()) {
      this.destroyLabel(text);
    }
    this.labelById.clear();
  }

  private destroyLabel(text: Text): void {
    if (text.parent === this.container) {
      this.container.removeChild(text);
    }
    text.destroy();
  }

  private applyDescriptors(
    descriptors: AxisLabelDescriptor[],
    options: { recreate: boolean },
  ): void {
    if (!this.worldToOverlay) {
      return;
    }

    descriptors = this.resolveOrientations(descriptors);
    const descriptorIds = new Set(descriptors.map((d) => d.id));

    for (const id of this.labelById.keys()) {
      if (!descriptorIds.has(id)) {
        const orphan = this.labelById.get(id);
        if (orphan) {
          this.destroyLabel(orphan);
        }
        this.labelById.delete(id);
      }
    }

    const visibleXTickIds = this.computeVisibleXTickIds(descriptors);

    for (const descriptor of descriptors) {
      if (descriptor.kind === 'x-tick' && !visibleXTickIds.has(descriptor.id)) {
        const hidden = this.labelById.get(descriptor.id);
        if (hidden) {
          hidden.visible = false;
        }
        continue;
      }

      const overlayPos = this.projectDescriptor(descriptor);

      let text = this.labelById.get(descriptor.id);
      if (!text || options.recreate) {
        if (text) {
          this.destroyLabel(text);
        }
        text = this.createText(descriptor);
        this.labelById.set(descriptor.id, text);
        this.container.addChild(text);
      } else {
        this.updateTextContent(text, descriptor);
      }

      text.x = overlayPos.x;
      text.y = overlayPos.y;
      text.angle = descriptor.angleDeg;
      text.anchor.set(descriptor.anchorX, descriptor.anchorY);
      text.visible = true;
    }
  }

  private projectDescriptor(descriptor: AxisLabelDescriptor): { x: number; y: number } {
    const overlayPos = this.worldToOverlay!({
      x: descriptor.worldX,
      y: descriptor.worldY,
    });
    if (descriptor.kind !== 'format-mention' || this.viewportWidth <= 0) {
      return overlayPos;
    }
    const halfWidth =
      (descriptor.labelWidth ?? descriptor.text.length * descriptor.fontSize * 0.6) / 2;
    return {
      x: Math.min(this.viewportWidth - halfWidth, Math.max(halfWidth, overlayPos.x)),
      y: overlayPos.y,
    };
  }

  private computeVisibleXTickIds(descriptors: AxisLabelDescriptor[]): Set<string> {
    if (!this.worldToOverlay) {
      return new Set();
    }

    const xTickItems = descriptors
      .filter((d) => d.kind === 'x-tick')
      .map((d) => {
        const overlay = this.worldToOverlay!({ x: d.worldX, y: d.worldY });
        return {
          id: d.id,
          priority: d.priority,
          ...this.horizontalCollisionBox(d, overlay.x),
        };
      });

    return selectNonOverlappingLabels(xTickItems);
  }

  private horizontalCollisionBox(descriptor: AxisLabelDescriptor, x: number) {
    const bounds = rotatedLabelBounds(
      descriptor.labelWidth ?? descriptor.text.length * descriptor.fontSize * 0.6,
      descriptor.fontSize * 1.2, descriptor.angleDeg, descriptor.anchorX, descriptor.anchorY,
    );
    return { x: x + bounds.left, width: bounds.right - bounds.left, anchorX: 0 };
  }

  private resolveOrientations(descriptors: AxisLabelDescriptor[]): AxisLabelDescriptor[] {
    const candidates = descriptors.filter(d => d.kind === 'x-tick');
    if (!candidates.some(d => d.automaticOrientation)) return descriptors;
    const angle = resolveAutomaticLabelAngle(candidates.map(d => {
      const projected = this.worldToOverlay!({ x: d.worldX, y: d.worldY });
      return {
        id: d.id, x: projected.x,
        width: d.labelWidth ?? d.text.length * d.fontSize * 0.6, anchorX: 0.5,
      };
    }));
    return descriptors.map(d => d.automaticOrientation
      ? { ...d, angleDeg: angle, anchorX: angle === 0 ? 0.5 : 0 }
      : d);
  }

  private createText(descriptor: AxisLabelDescriptor): Text {
    const text = new Text({
      text: descriptor.text,
      style: {
        fontSize: descriptor.fontSize,
        fill: descriptor.fill,
        fontFamily: descriptor.fontFamily,
        fontWeight: (descriptor.fontWeight ?? 'normal') as TextStyleFontWeight,
        fontStyle: (descriptor.fontStyle ?? 'normal') as TextStyleFontStyle,
      },
    });
    text.eventMode = 'none';
    return text;
  }

  private updateTextContent(text: Text, descriptor: AxisLabelDescriptor): void {
    if (text.text !== descriptor.text) {
      text.text = descriptor.text;
    }
    text.style.fontSize = descriptor.fontSize;
    text.style.fill = descriptor.fill;
    text.style.fontFamily = descriptor.fontFamily;
    text.style.fontWeight = (descriptor.fontWeight ?? 'normal') as TextStyleFontWeight;
    text.style.fontStyle = (descriptor.fontStyle ?? 'normal') as TextStyleFontStyle;
  }
}
