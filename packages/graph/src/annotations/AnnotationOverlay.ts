import { Container, Graphics, Text } from 'pixi.js';
import {
  ANNOTATION_COLORS,
  type AnnotationStyle,
  type CoveredRow,
  type ResolvedAnnotation,
} from '@actograph/core';
import type { AnnotationChangeEvent, GraphToolHost } from '../interaction/types';
import { measureAxisTextWidth } from '../utils/text-metrics.utils';
import {
  PIN_RADIUS_PX,
  applyAnnotationPatch,
  hitTestAnnotations,
  layoutAnnotations,
  lineHeightOf,
  type AnnotationLayout,
  type AnnotationPart,
  type EpisodeLayout,
  type NoteLayout,
  type ZoneEdges,
  type ZoneLayout,
} from './annotation-layout';
import {
  drawZoneHandles, EPISODE_SHAPES, HIGHLIGHT_WIDTH_PX, LABEL_FILL_ALPHA, NOTE_SHAPES, paintOf, ZONE_SHAPES, type Pen,
} from './annotation-shapes';
import { AnnotationTextCache } from './annotation-text';

const FONT_FAMILY = 'Arial';

/** Textes mesurés dans la police des annotations. */
export const createAnnotationTexts = (): AnnotationTextCache =>
  new AnnotationTextCache((text, fontSize) => measureAxisTextWidth(text, fontSize, FONT_FAMILY));
export const ANNOTATION_TEXT_COLOR = '#3B3B3B';
const LABEL_MARGIN_PX = 3;
const DRAFT_ID = '__draft__';

/** Durée en cours de tracé, dans la forme et la couleur choisies. */
export interface AnnotationDraftZone extends Partial<AnnotationStyle> {
  atMs: number;
  toMs: number;
  categoryId?: string;
  yRatio?: number;
  rows?: CoveredRow[];
  offset?: { dx: number; dy: number };
}

/** Partie d'une annotation sous le pointeur. */
export interface AnnotationHit {
  id: string;
  part: AnnotationPart;
  /** Bords pris (`zone-edge`). */
  edges?: ZoneEdges;
}

interface AnnotationView {
  root: Container;
  graphics: Graphics;
  text: Text;
  /** Ce qui est dessiné : la vue n'est redessinée que s'il change. */
  signature: string;
}

/**
 * Calque écran des annotations (bulles avec flèche, zones, pastilles), dans
 * `overlayRoot`. Dessiné avec `Graphics` et `Text` seulement, pour l'export SVG.
 *
 * Voir `docs/features/ajuster-annoter-graphe.md`.
 */
export class AnnotationOverlay {
  readonly container: Container;
  private items: ResolvedAnnotation[] = [];
  private visible = true;
  private interactive = true;
  private exporting = false;
  private openedId: string | null = null;
  private highlightedId: string | null = null;
  /** La surbrillance montre aussi les poignées des bords. */
  private handles = false;
  private preview: { id: string; patch: AnnotationChangeEvent['patch'] } | null = null;
  private draft: AnnotationDraftZone | null = null;
  private layouts: AnnotationLayout[] = [];
  /** `GraphToolHost.getRevision` à la dernière disposition. */
  private laidOutRevision: number | null = null;
  private readonly views = new Map<string, AnnotationView>();
  private readonly texts = createAnnotationTexts();

  constructor(private readonly host: GraphToolHost) {
    this.container = new Container();
    this.container.eventMode = 'none';
  }

  /**
   * Change les données et l'affichage en un seul dessin ; un réglage absent
   * garde sa valeur. De nouvelles données retirent l'aperçu et l'ébauche.
   * `interactive: false` : les infobulles sont dessinées en bulles.
   */
  public update({ items, visible, interactive }: {
    items?: ResolvedAnnotation[];
    visible?: boolean;
    interactive?: boolean;
  }): void {
    if (items) {
      this.items = items;
      this.preview = null;
      this.draft = null;
      this.texts.keepOnly(new Set(items.map((item) => item.id)));
    }
    this.visible = visible ?? this.visible;
    this.interactive = interactive ?? this.interactive;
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

  /** `handles` : l'annotation se saisit, une zone montre les poignées de ses bords. */
  public setHighlighted(id: string | null, handles = false): void {
    if (id === this.highlightedId && handles === this.handles) return;
    this.highlightedId = id;
    this.handles = handles;
    this.redraw();
  }

  /** Aperçu d'un glisser : l'annotation est dessinée avec ce patch, sans changer les données. */
  public setPreview(id: string | null, patch?: AnnotationChangeEvent['patch']): void {
    if (!patch && !this.preview) return;
    this.preview = id && patch ? { id, patch } : null;
    this.redraw();
  }

  /** Ébauche d'une zone en cours de tracé. */
  public setDraft(draft: AnnotationDraftZone | null): void {
    if (!draft && !this.draft) return;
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
    this.redraw();
  }

  /** Après une reprojection. */
  public syncPositions(): void {
    if (this.laidOutRevision !== this.host.getRevision()) this.redraw();
  }

  public destroy(): void {
    this.releaseViews();
    this.items = [];
    this.layouts = [];
    this.container.destroy({ children: true });
  }

  private redraw(): void {
    if (this.render()) this.host.requestRender();
  }

  private computeLayouts(): AnnotationLayout[] {
    const plot = this.visible ? this.host.getPlotRect() : null;
    if (!plot) return [];
    let items = this.items;
    const preview = this.exporting ? null : this.preview;
    if (preview) {
      items = items.map((item) =>
        item.id === preview.id ? applyAnnotationPatch(item, preview.patch) : item);
    }
    if (this.draft && !this.exporting) {
      items = [...items, {
        shape: 'band', color: ANNOTATION_COLORS[0], offset: { dx: 0, dy: 0 },
        ...this.draft, id: DRAFT_ID, kind: 'zone', text: '', show: 'always',
      }];
    }
    // Lues une fois : les mêmes pour toutes les zones.
    const plotRows = items.some(({ kind }) => kind === 'zone') ? this.host.getPlotRows() : [];
    return layoutAnnotations(items, {
      plot,
      frame: this.host.getCanvasSize(),
      fontSize: this.host.getFontSize(),
      timeToX: (ms) => this.host.timeToX(ms),
      getRowAnchor: (categoryId, name) => this.host.getRowAnchor(categoryId, name),
      getPlotRows: () => plotRows,
      texts: this.texts,
      collapsible: this.interactive && !this.exporting,
      openedId: this.openedId,
    });
  }

  /** Redessine les vues qui changent. Vrai s'il y en a. */
  private render(): boolean {
    this.laidOutRevision = this.host.getRevision();
    this.layouts = this.computeLayouts();
    const highlightedId = this.exporting ? null : this.highlightedId;
    const fontSize = this.host.getFontSize();
    let changed = false;

    const shown = new Set(this.layouts.map((layout) => layout.id));
    for (const [id, view] of this.views) {
      if (shown.has(id)) continue;
      view.root.destroy({ children: true });
      this.views.delete(id);
      changed = true;
    }
    for (const [index, layout] of this.layouts.entries()) {
      const view = this.getView(layout.id);
      if (this.container.children[index] !== view.root) {
        this.container.addChildAt(view.root, Math.min(index, this.container.children.length));
        changed = true;
      }
      const highlighted = layout.id === highlightedId;
      const signature = JSON.stringify([layout, highlighted, highlighted && this.handles, fontSize]);
      if (signature === view.signature) continue;
      view.signature = signature;
      changed = true;
      view.graphics.clear();
      const pen: Pen = { paint: paintOf(layout), highlighted, handles: highlighted && this.handles };
      if (layout.kind === 'note') this.drawNote(view, layout, pen, fontSize);
      else this.drawZone(view, layout, pen, fontSize);
    }
    return changed;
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
      text.roundPixels = true; // net, comme les libellés d'axe
      root.addChild(graphics);
      root.addChild(text);
      view = { root, graphics, text, signature: '' };
      this.views.set(id, view);
    }
    return view;
  }

  private releaseViews(): void {
    for (const view of this.views.values()) view.root.destroy({ children: true });
    this.views.clear();
  }

  private setText(
    view: AnnotationView, content: string, x: number, y: number, fontSize: number, color = ANNOTATION_TEXT_COLOR,
  ): void {
    const { text } = view;
    if (text.style.fill !== color) text.style.fill = color;
    text.visible = content !== '';
    if (text.style.fontSize !== fontSize) {
      text.style.fontSize = fontSize;
      text.style.lineHeight = lineHeightOf(fontSize);
    }
    if (text.text !== content) text.text = content;
    text.position.set(x, y);
  }

  private drawZone(view: AnnotationView, zone: ZoneLayout | EpisodeLayout, pen: Pen, fontSize: number): void {
    const { graphics } = view;
    const { textRect } = zone;
    if (zone.kind === 'zone') ZONE_SHAPES[zone.shape](graphics, zone, pen);
    // Le texte reste lisible sur un arrière-plan de n'importe quelle couleur.
    const vertical = zone.kind === 'zone' && zone.vertical;
    if (textRect && (zone.kind === 'zone' || zone.textAside)) {
      const [marginX, marginY] = vertical ? [0, LABEL_MARGIN_PX] : [LABEL_MARGIN_PX, 0];
      graphics.rect(textRect.left - marginX, textRect.top - marginY,
        textRect.right - textRect.left + 2 * marginX, textRect.bottom - textRect.top + 2 * marginY)
        .fill({ color: pen.paint.fill, alpha: LABEL_FILL_ALPHA });
    }
    if (zone.kind === 'episode') EPISODE_SHAPES[zone.shape](graphics, zone, pen);
    if (pen.handles) drawZoneHandles(graphics, zone, pen);
    view.text.rotation = vertical ? -Math.PI / 2 : 0;
    this.setText(view, zone.lines.join('\n'), textRect?.left ?? 0, (vertical ? textRect?.bottom : textRect?.top) ?? 0, fontSize);
  }

  private drawNote(view: AnnotationView, note: NoteLayout, pen: Pen, fontSize: number): void {
    const { graphics } = view;
    const { tip, bubble } = note;
    const { padding, inkText, draw } = NOTE_SHAPES[note.shape];
    if (bubble) draw(graphics, { ...note, bubble }, pen);
    if (note.pin) {
      graphics.circle(tip.x, tip.y, PIN_RADIUS_PX)
        .fill({ color: pen.paint.fill })
        .stroke({ color: pen.paint.ink, width: pen.highlighted ? HIGHLIGHT_WIDTH_PX : 1.5 });
    }
    this.setText(view, bubble ? note.lines.join('\n') : '', (bubble?.left ?? 0) + padding,
      (bubble?.top ?? 0) + padding, fontSize, inkText ? pen.paint.ink : ANNOTATION_TEXT_COLOR);
  }
}
