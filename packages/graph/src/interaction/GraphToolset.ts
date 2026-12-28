import { Container } from 'pixi.js';
import type { AnnotationStyle, IReading, ResolvedAnnotation } from '@actograph/core';
import { AdjustTool } from '../adjust/AdjustTool';
import { AnnotateTool } from '../annotations/AnnotateTool';
import { AnnotationOverlay } from '../annotations/AnnotationOverlay';
import { AnnotationTooltips } from '../annotations/annotation-tooltips';
import { GhostOverlay } from '../ghost/GhostOverlay';
import { GRAPH_CANVAS_CURSOR_IDLE } from '../utils/graph-cursor.constants';
import { createGraphToolHost, type GraphToolScene, type SceneToolHost } from './graph-tool-host';
import { ToolController } from './ToolController';
import type {
  AdjustOptions,
  AdjustScreenTarget,
  AdjustTargets,
  AnnotationToolKind,
  AnnotationToolOptions,
  GraphToolId,
} from './types';

/** Ce que les outils lisent du graphe et lui demandent. */
export interface GraphToolsetScene extends GraphToolScene {
  isInteractive(): boolean;
  /** Vrai pendant un export : la vue est temporaire. */
  isExporting(): boolean;
  getCanvas(): HTMLCanvasElement | null;
  /** Demande une image (une seule par trame, sans reconstruire la scène). */
  requestRender(): void;
  emit(event: string, payload: unknown): void;
  isPanning(): boolean;
  /** Le déplacement du graphe, le clic et le repère de survol en cours s'arrêtent. */
  stopPanning(): void;
  /** Le graphe suit de nouveau le pointeur, depuis cette position. */
  resumePanning(clientX: number, clientY: number): void;
  setHoverSuppressed(suppressed: boolean): void;
}

/** Calques et outils d'un graphe initialisé. */
interface GraphToolParts {
  sceneHost: SceneToolHost;
  controller: ToolController;
  adjust: AdjustTool;
  annotate: AnnotateTool;
  annotations: AnnotationOverlay;
  /** Infobulles dans Consulter et Ajuster. */
  tooltips: AnnotationTooltips;
  ghost: GhostOverlay;
  /**
   * Emplacements des deux calques dans `overlayRoot` : un export les masque
   * sans toucher à la visibilité que les calques règlent eux-mêmes.
   */
  annotationSlot: Container;
  ghostSlot: Container;
  /** Conteneur des outils, entre les annotations et le survol (`GraphToolHost.overlayRoot`). */
  layer: Container;
}

/** Ce que l'écran a demandé : gardé avant `mount()`, appliqué dès que les outils existent. */
interface GraphToolRequests {
  tool: GraphToolId;
  annotationKind: AnnotationToolKind;
  annotationStyle: Partial<AnnotationStyle>;
  adjustTargets: AdjustTargets | null;
  adjustOptions: AdjustOptions;
  annotations: ResolvedAnnotation[];
  annotationsVisible: boolean;
  annotationsInteractive: boolean;
  ghostReadings: IReading[] | null;
}

/**
 * Les outils du graphe et leurs calques, pour `PixiApp` : création, réglages
 * demandés par l'écran, synchronisation, export, curseur et survol. Les
 * réglages donnés avant `mount()` sont gardés ; après `destroy()`, plus rien
 * n'a d'effet à l'écran.
 */
export class GraphToolset {
  private parts: GraphToolParts | null = null;
  private readonly requests: GraphToolRequests = {
    tool: 'view',
    annotationKind: 'note',
    annotationStyle: {},
    adjustTargets: null,
    adjustOptions: {},
    annotations: [],
    annotationsVisible: true,
    annotationsInteractive: true,
    ghostReadings: null,
  };
  /** Curseur demandé par l'outil actif, `null` : celui du graphe. */
  private toolCursor: string | null = null;
  private hoverSuppressedByExport = false;
  /** L'outil actif montre une cible sous le pointeur. */
  private hoverSuppressedByTool = false;
  /** Pendant une synchronisation, une image est déjà prévue : les calques n'en demandent pas une autre. */
  private syncing = false;

  constructor(private readonly scene: GraphToolsetScene) {}

  /** Crée les outils et leur applique les réglages déjà donnés. Rend les conteneurs à empiler. */
  public mount(): { ghost: Container; annotations: Container; tools: Container } {
    const parts = this.createParts();
    this.parts = parts;
    const { requests } = this;
    parts.adjust.setOptions(requests.adjustOptions);
    parts.adjust.setTargets(requests.adjustTargets);
    parts.ghost.setReadings(requests.ghostReadings);
    parts.annotations.update({
      items: requests.annotations,
      visible: requests.annotationsVisible,
      interactive: this.scene.isInteractive() && requests.annotationsInteractive,
    });
    parts.annotate.setKind(requests.annotationKind, requests.annotationStyle);
    // Sans interaction, aucun geste n'arrive : le graphe reste en consultation.
    if (this.scene.isInteractive()) parts.controller.setTool(requests.tool);
    return { ghost: parts.ghostSlot, annotations: parts.annotationSlot, tools: parts.layer };
  }

  public destroy(): void {
    const { parts } = this;
    this.parts = null;
    if (!parts) return;
    parts.controller.destroy();
    parts.annotations.destroy();
    parts.ghost.destroy();
  }

  // --- Réglages demandés par l'écran (voir les méthodes de même nom de `PixiApp`) ---

  public setTool(tool: GraphToolId, options?: AnnotationToolOptions): void {
    const { requests, parts } = this;
    requests.tool = tool;
    requests.annotationKind = options?.annotationKind ?? requests.annotationKind;
    requests.annotationStyle = options?.annotationStyle ?? requests.annotationStyle;
    if (!parts) return;
    parts.annotate.setKind(requests.annotationKind, requests.annotationStyle);
    if (!this.scene.isInteractive() || parts.controller.getTool() === tool) return;
    this.toolCursor = null;
    parts.tooltips.close();
    parts.controller.setTool(tool);
    this.applyRestingCursor();
    this.scene.requestRender();
  }

  public getTool(): GraphToolId {
    return this.parts?.controller.getTool() ?? this.requests.tool;
  }

  public setAdjustTargets(targets: AdjustTargets | null): void {
    this.requests.adjustTargets = targets;
    this.parts?.adjust.setTargets(targets);
    this.presentTool();
  }

  public setAdjustOptions(options: AdjustOptions): void {
    this.requests.adjustOptions = options;
    this.parts?.adjust.setOptions(options);
  }

  public clearAdjustPreview(): void {
    this.parts?.adjust.clearPreview();
    this.scene.requestRender();
  }

  /** Cibles d'Ajuster en coordonnées client de la fenêtre. */
  public getAdjustScreenTargets(): AdjustScreenTarget[] {
    const rect = this.scene.getCanvas()?.getBoundingClientRect();
    if (!rect || !this.parts) return [];
    return this.parts.adjust.getScreenTargets()
      .map((target) => ({ ...target, x: target.x + rect.left, y: target.y + rect.top }));
  }

  public setAnnotations(
    items: ResolvedAnnotation[],
    options?: { visible?: boolean; interactive?: boolean },
  ): void {
    const { requests } = this;
    requests.annotations = items;
    requests.annotationsVisible = options?.visible ?? requests.annotationsVisible;
    requests.annotationsInteractive = options?.interactive ?? requests.annotationsInteractive;
    this.parts?.annotations.update({
      items,
      visible: requests.annotationsVisible,
      interactive: this.scene.isInteractive() && requests.annotationsInteractive,
    });
    this.parts?.annotate.onItemsReplaced();
  }

  public setAnnotationsVisible(visible: boolean): void {
    this.requests.annotationsVisible = visible;
    this.parts?.annotations.update({ visible });
  }

  /** Met une annotation en évidence, `null` : aucune. */
  public highlightAnnotation(id: string | null): void {
    this.parts?.annotations.setHighlighted(id);
  }

  public setGhostReadings(readings: IReading[] | null): void {
    this.requests.ghostReadings = readings;
    this.parts?.ghost.setReadings(readings);
  }

  /** Durée d'un pixel à l'écran, zoom compris ; `null` sans échelle de temps. */
  public getMsPerPixel(): number | null {
    return this.parts?.sceneHost.host.msPerPixel() ?? null;
  }

  // --- Synchronisation : une image suit toujours, demandée par l'appelant -------

  /** Après un dessin des données. `recreate` : les textures de texte sont périmées. */
  public syncAfterDraw(recreate: boolean): void {
    this.synchronize((parts, exporting) => {
      this.syncOverlays(parts, recreate, exporting);
      if (!exporting) parts.controller.sync();
    });
  }

  /**
   * Après un redimensionnement ou un changement de format de l'heure, sans
   * dessin des données : un aperçu relâché attend toujours le sien.
   */
  public syncAfterRelabel(recreate: boolean): void {
    this.synchronize((parts, exporting) => {
      this.syncOverlays(parts, recreate, exporting);
      if (!exporting) parts.controller.syncPositions();
    });
  }

  /** Après un déplacement ou un zoom de la vue. */
  public syncPositions(): void {
    this.synchronize((parts, exporting) => {
      parts.annotations.syncPositions();
      if (exporting) return;
      parts.ghost.syncPositions();
      parts.controller.syncPositions();
    });
  }

  /**
   * Pendant une capture : les outils et le tracé d'origine sont masqués ; les
   * annotations passent en rendu d'export, ou sont masquées si l'export n'en
   * veut pas. Rend la fonction qui remet tout en place.
   */
  public prepareExport(withAnnotations: boolean): () => void {
    const { parts } = this;
    if (!parts) return () => undefined;
    // La vue change le temps de l'export : un geste en cours n'a plus de sens.
    parts.controller.cancelGesture();
    parts.layer.visible = false;
    parts.ghostSlot.visible = false;
    parts.annotationSlot.visible = withAnnotations;
    parts.annotations.setExportMode(true);
    return () => {
      if (this.parts !== parts) return;
      parts.layer.visible = true;
      parts.ghostSlot.visible = true;
      parts.annotationSlot.visible = true;
      parts.annotations.setExportMode(false);
    };
  }

  /** L'export est fini et la vue rétablie. */
  public syncAfterExport(): void {
    this.parts?.ghost.sync();
    this.presentTool();
  }

  // --- Gestes, curseur et survol ----------------------------------------------

  /** Contrôleur des gestes, `null` avant `mount()` et après `destroy()`. */
  public get controller(): ToolController | null {
    return this.parts?.controller ?? null;
  }

  /** Souris sans bouton enfoncé, `null` hors du canevas : infobulles de Consulter et d'Ajuster. */
  public hoverTooltips(pointer: { clientX: number; clientY: number } | null): void {
    if (this.getTool() === 'annotate') return;
    this.parts?.tooltips.hover(pointer && this.clientToScreen(pointer));
  }

  /** Toucher dans Consulter : l'infobulle sous le pointeur. */
  public tapTooltip(pointer: { clientX: number; clientY: number }, pointerType: string): void {
    this.parts?.tooltips.toggle(this.clientToScreen(pointer), pointerType);
  }

  /** Curseur hors déplacement du graphe : celui de l'outil actif, sinon celui du graphe. */
  public getRestingCursor(): string {
    return this.toolCursor ?? GRAPH_CANVAS_CURSOR_IDLE;
  }

  public setHoverSuppressedByExport(suppressed: boolean): void {
    this.hoverSuppressedByExport = suppressed;
    this.updateHoverSuppression();
  }

  private createParts(): GraphToolParts {
    const layer = new Container();
    layer.eventMode = 'none';
    const controllerOf = () => this.parts?.controller;
    const sceneHost = createGraphToolHost(this.scene, {
      overlayRoot: layer,
      requestRender: () => {
        if (!this.syncing) this.scene.requestRender();
      },
      emit: (event, payload) => this.scene.emit(event, payload),
      setCursor: (cursor) => {
        this.toolCursor = cursor;
        if (!this.scene.isPanning()) this.applyRestingCursor();
      },
      setHoverSuppressed: (suppressed) => {
        if (suppressed === this.hoverSuppressedByTool) return;
        this.hoverSuppressedByTool = suppressed;
        this.updateHoverSuppression();
      },
      takeGesture: (pointerId) => controllerOf()?.takeGesture(pointerId) ?? false,
      holdGesture: (pointerId) => controllerOf()?.holdGesture(pointerId),
      releaseHold: (pointerId) => controllerOf()?.releaseHold(pointerId),
      toggleTooltip: (pointer) => this.parts?.tooltips.toggle(pointer, pointer.pointerType) ?? false,
    });
    const { host } = sceneHost;
    const annotations = new AnnotationOverlay(host);
    const ghost = new GhostOverlay(host);
    const adjust = new AdjustTool(host);
    const annotate = new AnnotateTool(host, annotations);
    const annotationSlot = new Container();
    annotationSlot.addChild(annotations.container);
    const ghostSlot = new Container();
    ghostSlot.addChild(ghost.container);
    const refreshPointer = () => {
      this.updateHoverSuppression();
      this.applyRestingCursor();
    };
    const controller = new ToolController(
      {
        getCanvas: () => this.scene.getCanvas(),
        isBlocked: () => this.scene.isExporting(),
        onHeld: () => {
          this.scene.stopPanning();
          refreshPointer();
        },
        onReleased: refreshPointer,
        onHoldReleased: (clientX, clientY) => this.scene.resumePanning(clientX, clientY),
      },
      { adjust, annotate },
    );
    return {
      sceneHost, controller, adjust, annotate, annotations, ghost, annotationSlot, ghostSlot, layer,
      tooltips: new AnnotationTooltips(annotations),
    };
  }

  private synchronize(sync: (parts: GraphToolParts, exporting: boolean) => void): void {
    if (!this.parts) return;
    this.syncing = true;
    try {
      sync(this.parts, this.scene.isExporting());
    } finally {
      this.syncing = false;
    }
  }

  /** Pendant un export, la vue est temporaire : seules les annotations suivent, le reste est remis à la fin. */
  private syncOverlays(parts: GraphToolParts, recreate: boolean, exporting: boolean): void {
    parts.sceneHost.sceneChanged();
    parts.annotations.sync({ recreate });
    if (!exporting) parts.ghost.sync();
  }

  /** Remet l'outil actif sur la scène affichée, sans dessin des données. */
  private presentTool(): void {
    if (!this.parts || this.scene.isExporting() || !this.scene.isReadable()) return;
    this.parts.controller.syncPositions();
    this.scene.requestRender();
  }

  private clientToScreen({ clientX, clientY }: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.scene.getCanvas()?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  }

  private applyRestingCursor(): void {
    const canvas = this.scene.getCanvas();
    if (canvas) canvas.style.cursor = this.getRestingCursor();
  }

  /** Le survol se tait pendant un export, pendant un geste tenu par un outil et sur une cible. */
  private updateHoverSuppression(): void {
    this.scene.setHoverSuppressed(
      this.hoverSuppressedByExport || this.hoverSuppressedByTool || (this.controller?.isHeld() ?? false),
    );
  }
}
