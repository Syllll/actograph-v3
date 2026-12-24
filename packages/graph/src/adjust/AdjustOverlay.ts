import { Container, Graphics, Text } from 'pixi.js';
import { TOOL_ACCENT_COLOR } from '../interaction/constants';
import type { GraphToolHost } from '../interaction/types';
import { FRIEZE_SEGMENT_STROKE } from '../lib/axis-layout.constants';
import { measureAxisTextWidth } from '../utils/text-metrics.utils';
import {
  EVENT_RING_RADIUS_PX,
  HANDLE_HEIGHT_PX,
  HANDLE_WIDTH_PX,
  type AdjustScene,
  type PlacedMark,
  type PlacedSegment,
} from './adjust-geometry';
import type { PreviewShapes } from './adjust-preview';

const HANDLE_FILL = '#FFFFFF';
const HANDLE_BORDER = '#1C1917';
const DISABLED_FILL = '#ECECEC';
const DISABLED_BORDER = '#B5B5B5';
const HANDLE_BORDER_WIDTH_PX = 2;
const ACTIVE_SCALE = 1.3;
const EVENT_RING_DASHES = 10;
const EVENT_RING_WIDTH_PX = 1.5;
const SEGMENT_HALO_PX = 5;
const SEGMENT_HALO_ALPHA = 0.3;

const BUBBLE_FILL = '#1C1917';
const BUBBLE_TEXT = '#FFFFFF';
const BUBBLE_FONT = 'Arial';
const BUBBLE_PADDING_X = 8;
const BUBBLE_PADDING_Y = 5;
const BUBBLE_RADIUS_PX = 6;

/** Ce qui est mis en surbrillance. */
export type AdjustHighlight =
  | { kind: 'mark'; placed: PlacedMark }
  | { kind: 'segment'; placed: PlacedSegment };

export interface AdjustBubble {
  text: string;
  /** Point visé (pointeur). */
  x: number;
  y: number;
  /** Distance à laisser libre autour du point (anneau au doigt). */
  clearance: number;
}

type MarkState = 'rest' | 'disabled' | 'active';

/**
 * Calque écran de l'outil Ajuster : cibles, surbrillance, aperçu d'un glisser
 * et bulle de temps. Il dessine ce qu'on lui donne, sans rien décider.
 */
export class AdjustOverlay {
  readonly container = new Container();
  private readonly halo = new Graphics();
  private readonly preview = new Graphics();
  private readonly targets = new Graphics();
  private readonly active = new Graphics();
  private readonly bubble = new Graphics();
  private bubbleText: Text | null = null;

  constructor(private readonly host: GraphToolHost) {
    this.container.eventMode = 'none';
    this.container.visible = false;
    this.container.addChild(this.halo, this.preview, this.targets, this.active, this.bubble);
    host.overlayRoot.addChild(this.container);
  }

  public setVisible(visible: boolean): void {
    this.container.visible = visible;
  }

  /** Cibles au repos, sans celles de `hiddenIds` (en cours de déplacement). */
  public drawTargets(scene: AdjustScene, hiddenIds: ReadonlySet<string>): void {
    this.targets.clear();
    const disabled: PlacedMark[] = [];
    const offered: PlacedMark[] = [];
    // Dans un groupe dense, des centaines de cibles peuvent tomber au même pixel.
    const drawn = new Set<string>();
    for (const placed of scene.marks) {
      const { id } = placed.mark;
      if (hiddenIds.has(id)) continue;
      if (!scene.disabled.has(id)) {
        offered.push(placed);
        continue;
      }
      const key = `${Math.round(placed.x)}|${Math.round(placed.y)}|${placed.shape}`;
      if (drawn.has(key)) continue;
      drawn.add(key);
      disabled.push(placed);
    }
    this.drawMarks(this.targets, disabled, 'disabled');
    this.drawMarks(this.targets, offered, 'rest');
  }

  public drawHighlight(highlight: AdjustHighlight | null): void {
    this.halo.clear();
    this.active.clear();
    if (highlight?.kind === 'mark') this.drawMarks(this.active, [highlight.placed], 'active');
    else if (highlight) this.drawHalo(highlight.placed);
  }

  public drawPreview(shapes: PreviewShapes, marks: readonly PlacedMark[], bubble: AdjustBubble | null): void {
    const { preview } = this;
    this.halo.clear();
    preview.clear();
    const background = this.host.getBackgroundColor();
    for (const { left, top, right, bottom } of shapes.masks) {
      preview.rect(left, top, right - left, bottom - top).fill({ color: background });
    }
    for (const { left, top, right, bottom, color } of shapes.blocks) {
      preview.rect(left, top, right - left, bottom - top)
        .fill({ color })
        .stroke({ ...FRIEZE_SEGMENT_STROKE });
    }
    for (const { x1, y1, x2, y2, color, width } of shapes.lines) {
      preview.moveTo(x1, y1).lineTo(x2, y2).stroke({ color, width });
    }
    for (const { x, y, radius, color } of shapes.dots) preview.circle(x, y, radius).fill({ color });

    this.active.clear();
    this.drawMarks(this.active, marks, 'active');
    this.drawBubble(bubble);
  }

  public clearPreview(): void {
    this.preview.clear();
    this.active.clear();
    this.halo.clear();
    this.drawBubble(null);
  }

  public destroy(): void {
    this.container.destroy({ children: true });
    this.bubbleText = null;
  }

  /** Les poignées sont peintes en une fois : il peut y en avoir un millier. */
  private drawMarks(graphics: Graphics, marks: readonly PlacedMark[], state: MarkState): void {
    const scale = state === 'active' ? ACTIVE_SCALE : 1;
    const width = HANDLE_WIDTH_PX * scale;
    const height = HANDLE_HEIGHT_PX * scale;
    const handles = marks.filter(({ shape }) => shape === 'handle');
    for (const { x, y } of handles) {
      graphics.roundRect(x - width / 2, y - height / 2, width, height, width / 2);
    }
    if (handles.length > 0) {
      const border = { rest: HANDLE_BORDER, disabled: DISABLED_BORDER, active: TOOL_ACCENT_COLOR }[state];
      graphics
        .fill({ color: state === 'disabled' ? DISABLED_FILL : HANDLE_FILL })
        .stroke({ color: border, width: HANDLE_BORDER_WIDTH_PX });
    }
    for (const placed of marks) {
      if (placed.shape === 'event') this.drawEvent(graphics, placed, state, scale);
    }
  }

  private drawEvent(graphics: Graphics, { mark, x, y }: PlacedMark, state: MarkState, scale: number): void {
    const dot = this.host.getSeriesStyle(mark.categoryId, mark.observableName).width / 2;
    const radius = Math.max(EVENT_RING_RADIUS_PX, dot + 4) * scale;
    const step = (2 * Math.PI) / EVENT_RING_DASHES;
    for (let i = 0; i < EVENT_RING_DASHES; i++) {
      const start = i * step;
      graphics
        .moveTo(x + radius * Math.cos(start), y + radius * Math.sin(start))
        .arc(x, y, radius, start, start + step * 0.6);
    }
    graphics.stroke({
      color: {
        rest: this.host.getSeriesColor(mark.categoryId, mark.observableName),
        disabled: DISABLED_BORDER,
        active: TOOL_ACCENT_COLOR,
      }[state],
      width: EVENT_RING_WIDTH_PX * scale,
    });
  }

  private drawHalo({ segment, left, right, y, band }: PlacedSegment): void {
    if (band) {
      this.halo.rect(left, band.top, right - left, band.bottom - band.top)
        .stroke({ color: TOOL_ACCENT_COLOR, width: HANDLE_BORDER_WIDTH_PX * ACTIVE_SCALE });
      return;
    }
    const half = this.host.getSeriesStyle(segment.categoryId, segment.observableName).width / 2 + SEGMENT_HALO_PX;
    this.halo.roundRect(left - 2, y - half, right - left + 4, 2 * half, half)
      .fill({
        color: this.host.getSeriesColor(segment.categoryId, segment.observableName),
        alpha: SEGMENT_HALO_ALPHA,
      });
  }

  /** Au-dessus du point visé ; à côté s'il n'y a pas la place. */
  private drawBubble(bubble: AdjustBubble | null): void {
    this.bubble.clear();
    if (!bubble) {
      // Détruit, pas caché : sa texture ne survit pas à une perte du contexte graphique.
      this.bubbleText?.destroy();
      this.bubbleText = null;
      return;
    }
    const fontSize = this.host.getFontSize() + 1;
    this.bubbleText ??= this.container.addChild(new Text({
      text: '', style: { fontFamily: BUBBLE_FONT, fontSize, fontWeight: 'bold', fill: BUBBLE_TEXT },
    }));
    if (this.bubbleText.text !== bubble.text) this.bubbleText.text = bubble.text;

    const canvas = this.host.getCanvasSize();
    const textWidth = Math.ceil(measureAxisTextWidth(bubble.text, fontSize, BUBBLE_FONT) * 1.08);
    const width = textWidth + 2 * BUBBLE_PADDING_X;
    const height = Math.round(fontSize * 1.25) + 2 * BUBBLE_PADDING_Y;
    let left = bubble.x - width / 2;
    let top = bubble.y - bubble.clearance - height;
    if (top < 0) {
      top = bubble.y - height / 2;
      left = bubble.x + bubble.clearance;
      if (left + width > canvas.width) left = bubble.x - bubble.clearance - width;
    }
    left = Math.max(0, Math.min(canvas.width - width, left));
    top = Math.max(0, Math.min(canvas.height - height, top));
    this.bubble.roundRect(left, top, width, height, BUBBLE_RADIUS_PX).fill({ color: BUBBLE_FILL });
    this.bubbleText.position.set(left + BUBBLE_PADDING_X, top + BUBBLE_PADDING_Y);
  }
}
