import { Container, Graphics, Text } from 'pixi.js';
import type { ResolvedAnnotation } from '@actograph/core';
import type { AnnotationChangeEvent, GraphToolHost } from '../interaction/types';
import { measureAxisTextWidth } from '../utils/text-metrics.utils';
import {
  BUBBLE_PADDING_PX,
  LINE_HEIGHT_RATIO,
  PIN_RADIUS_PX,
  ZONE_LABEL_PADDING_PX,
  applyAnnotationPatch,
  hitTestAnnotations,
  layoutAnnotations,
  type AnnotationLayout,
  type AnnotationPart,
  type NoteLayout,
  type ZoneLayout,
} from './annotation-layout';

const FONT_FAMILY = 'Arial';
export const ANNOTATION_BUBBLE_FILL = '#FFF6D6';
export const ANNOTATION_BUBBLE_BORDER = '#D9B44A';
export const ANNOTATION_TEXT_COLOR = '#3B3B3B';
export const ANNOTATION_ARROW_COLOR = '#A86A00';
const ZONE_FILL_ALPHA = 0.18;
const BUBBLE_RADIUS_PX = 6;
const ARROW_HEAD_PX = 7;
const HIGHLIGHT_WIDTH_PX = 2.5;
const DRAFT_ID = '__draft__';

/** Partie d'une annotation sous le pointeur. */
export interface AnnotationHit {
  id: string;
  part: AnnotationPart;
}

interface AnnotationView {
  root: Container;
  graphics: Graphics;
  text: Text;
}

/**
 * Calque écran des annotations (bulles avec flèche, zones, pastilles), dans
 * `overlayRoot`. Dessiné avec `Graphics` et `Text` seulement, pour l'export SVG.
 *
 * Contrat : voir `docs/plans/20261224-ajuster-annoter-graphe.md`, sections 3.6 et 5.2.
 */
export class AnnotationOverlay {
  readonly container: Container;
  private items: ResolvedAnnotation[] = [];
  private visible = true;
  private interactive = true;
  private exporting = false;
  private openedId: string | null = null;
  private highlightedId: string | null = null;
  private preview: { id: string; patch: AnnotationChangeEvent['patch'] } | null = null;
  private draft: { atMs: number; toMs: number; categoryId?: string } | null = null;
  private layouts: AnnotationLayout[] = [];
  private signature = '[]';
  private readonly views = new Map<string, AnnotationView>();
  private readonly widths = new Map<string, number>();

  constructor(protected readonly host: GraphToolHost) {
    this.container = new Container();
    this.container.eventMode = 'none';
  }

  public setItems(items: ResolvedAnnotation[]): void {
    this.items = items;
    this.preview = null;
    this.draft = null;
    this.widths.clear();
    this.redraw();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.redraw();
  }

  /** Faux : graphe non interactif, les infobulles sont dessinées en bulles. */
  public setInteractive(interactive: boolean): void {
    this.interactive = interactive;
    this.redraw();
  }

  /** Export : infobulles en bulles, ni pastille, ni surbrillance, ni aperçu. */
  public setExportMode(exporting: boolean): void {
    this.exporting = exporting;
    this.redraw();
  }

  /** Note en infobulle dont le texte est montré (survol ou toucher). */
  public setOpened(id: string | null): void {
    if (id === this.openedId) return;
    this.openedId = id;
    this.redraw();
  }

  public getOpened(): string | null {
    return this.openedId;
  }

  public setHighlighted(id: string | null): void {
    if (id === this.highlightedId) return;
    this.highlightedId = id;
    this.redraw();
  }

  /** Aperçu d'un glisser : l'annotation est dessinée avec ce patch, sans changer les données. */
  public setPreview(id: string | null, patch?: AnnotationChangeEvent['patch']): void {
    this.preview = id && patch ? { id, patch } : null;
    this.redraw();
  }

  /** Ébauche d'une zone en cours de tracé. */
  public setDraft(draft: { atMs: number; toMs: number; categoryId?: string } | null): void {
    this.draft = draft;
    this.redraw();
  }

  /** Données d'une annotation, sans l'aperçu. */
  public getItem(id: string): ResolvedAnnotation | null {
    return this.items.find((item) => item.id === id) ?? null;
  }

  /** Disposition dessinée d'une annotation, `null` si elle ne l'est pas. */
  public getLayout(id: string): AnnotationLayout | null {
    return this.layouts.find((layout) => layout.id === id) ?? null;
  }

  public hitTest(x: number, y: number, radius: number): AnnotationHit | null {
    return hitTestAnnotations(this.layouts.filter((l) => l.id !== DRAFT_ID), x, y, radius);
  }

  /** Annotation dont la pastille d'infobulle est sous le point, celle du dessus d'abord. */
  public hitTestPin(x: number, y: number, radius: number): string | null {
    for (let i = this.layouts.length - 1; i >= 0; i--) {
      const layout = this.layouts[i]!;
      if (layout.kind === 'note' && layout.pin
        && Math.hypot(x - layout.tip.x, y - layout.tip.y) <= radius) return layout.id;
    }
    return null;
  }

  /** Après un dessin de scène. `recreate` libère les textes (textures GPU périmées). */
  public sync(options?: { recreate?: boolean }): void {
    if (options?.recreate) this.releaseViews();
    this.widths.clear();
    if (this.render(options?.recreate ?? false)) this.host.requestRender();
  }

  /** Après une reprojection. */
  public syncPositions(): void {
    if (this.render(false)) this.host.requestRender();
  }

  public destroy(): void {
    this.releaseViews();
    this.items = [];
    this.layouts = [];
    this.container.destroy({ children: true });
  }

  private redraw(): void {
    this.render(false);
    this.host.requestRender();
  }

  private measure = (text: string): number => {
    const fontSize = this.host.getFontSize();
    const key = `${fontSize}:${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      width = measureAxisTextWidth(text, fontSize, FONT_FAMILY);
      this.widths.set(key, width);
    }
    return width;
  };

  private computeLayouts(): AnnotationLayout[] {
    const rows = this.visible ? this.host.getRowLayout() : null;
    if (!rows) return [];
    const plot = rows.plot;
    let items = this.items;
    const preview = this.exporting ? null : this.preview;
    if (preview) {
      items = items.map((item) =>
        item.id === preview.id ? applyAnnotationPatch(item, preview.patch) : item);
    }
    if (this.draft && !this.exporting) {
      items = [...items, {
        ...this.draft, id: DRAFT_ID, kind: 'zone', text: '', show: 'always', offset: { dx: 0, dy: 0 },
      }];
    }
    return layoutAnnotations(items, {
      plot,
      // Sans la taille du canevas, le coin du tracé borne les bulles.
      frame: this.host.getCanvasSize(),
      fontSize: this.host.getFontSize(),
      timeToX: (ms) => this.host.timeToX(ms),
      getRowAnchor: (categoryId, name) => this.host.getRowAnchor(categoryId, name),
      measure: this.measure,
      collapsible: this.interactive && !this.exporting,
      openedId: this.openedId,
    });
  }

  /** Vrai si le dessin a changé. */
  private render(force: boolean): boolean {
    this.layouts = this.computeLayouts();
    const highlighted = this.exporting ? null : this.highlightedId;
    const fontSize = this.host.getFontSize();
    const signature = this.layouts.length
      ? JSON.stringify([this.layouts, highlighted, fontSize])
      : '[]';
    if (!force && signature === this.signature) return false;
    this.signature = signature;

    const kept = new Set(this.layouts.map((layout) => layout.id));
    for (const [id, view] of this.views) {
      if (!kept.has(id)) {
        view.root.destroy({ children: true });
        this.views.delete(id);
      }
    }
    this.container.removeChildren();
    for (const layout of this.layouts) {
      const view = this.getView(layout.id);
      view.graphics.clear();
      if (layout.kind === 'zone') this.drawZone(view, layout, layout.id === highlighted, fontSize);
      else this.drawNote(view, layout, layout.id === highlighted, fontSize);
      this.container.addChild(view.root);
    }
    return true;
  }

  private getView(id: string): AnnotationView {
    let view = this.views.get(id);
    if (!view) {
      const root = new Container();
      const graphics = new Graphics();
      const text = new Text({
        text: '',
        style: { fontFamily: FONT_FAMILY, fill: ANNOTATION_TEXT_COLOR },
      });
      root.addChild(graphics);
      root.addChild(text);
      view = { root, graphics, text };
      this.views.set(id, view);
    }
    return view;
  }

  private releaseViews(): void {
    for (const view of this.views.values()) view.root.destroy({ children: true });
    this.views.clear();
    this.signature = '';
  }

  private setText(view: AnnotationView, content: string, x: number, y: number, fontSize: number): void {
    const { text } = view;
    text.visible = content !== '';
    if (text.style.fontSize !== fontSize) {
      text.style.fontSize = fontSize;
      text.style.lineHeight = Math.round(fontSize * LINE_HEIGHT_RATIO);
    }
    if (text.text !== content) text.text = content;
    text.position.set(x, y);
  }

  private drawZone(view: AnnotationView, zone: ZoneLayout, highlighted: boolean, fontSize: number): void {
    const { graphics } = view;
    const { left, top, right, bottom } = zone.rect;
    graphics.rect(left, top, right - left, bottom - top)
      .fill({ color: ANNOTATION_BUBBLE_BORDER, alpha: ZONE_FILL_ALPHA });
    if (highlighted) {
      graphics.rect(left, top, right - left, bottom - top)
        .stroke({ color: ANNOTATION_ARROW_COLOR, width: HIGHLIGHT_WIDTH_PX });
    } else {
      for (const x of [zone.startX, zone.endX]) {
        if (x !== null) graphics.moveTo(x, top).lineTo(x, bottom);
      }
      if (zone.startX !== null || zone.endX !== null) {
        graphics.stroke({ color: ANNOTATION_BUBBLE_BORDER, width: 1 });
      }
    }
    this.setText(view, zone.label, left + ZONE_LABEL_PADDING_PX, top + ZONE_LABEL_PADDING_PX, fontSize);
  }

  private drawNote(view: AnnotationView, note: NoteLayout, highlighted: boolean, fontSize: number): void {
    const { graphics } = view;
    const { tip, bubble, arrow } = note;
    const border = {
      color: highlighted ? ANNOTATION_ARROW_COLOR : ANNOTATION_BUBBLE_BORDER,
      width: highlighted ? HIGHLIGHT_WIDTH_PX : 1,
    };
    if (arrow) {
      const { from, to } = arrow;
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      graphics.moveTo(from.x, from.y).lineTo(to.x, to.y);
      for (const side of [-1, 1]) {
        const a = angle + Math.PI + side * Math.PI / 7;
        graphics.moveTo(to.x, to.y)
          .lineTo(to.x + Math.cos(a) * ARROW_HEAD_PX, to.y + Math.sin(a) * ARROW_HEAD_PX);
      }
      graphics.stroke({ color: ANNOTATION_ARROW_COLOR, width: 1.5 });
    }
    if (bubble) {
      graphics.roundRect(bubble.left, bubble.top, bubble.right - bubble.left,
        bubble.bottom - bubble.top, BUBBLE_RADIUS_PX)
        .fill({ color: ANNOTATION_BUBBLE_FILL })
        .stroke(border);
    }
    if (note.pin) {
      graphics.circle(tip.x, tip.y, PIN_RADIUS_PX)
        .fill({ color: ANNOTATION_BUBBLE_FILL })
        .stroke({ color: ANNOTATION_ARROW_COLOR, width: highlighted ? HIGHLIGHT_WIDTH_PX : 1.5 });
    }
    this.setText(view, bubble ? note.lines.join('\n') : '',
      (bubble?.left ?? 0) + BUBBLE_PADDING_PX, (bubble?.top ?? 0) + BUBBLE_PADDING_PX, fontSize);
  }
}
