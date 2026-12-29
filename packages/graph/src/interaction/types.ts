/**
 * Outils du graphe (Consulter, Ajuster, Annoter) : contrat entre `PixiApp`,
 * le contrôleur d'outils et les calques d'outil.
 *
 * Voir `docs/features/ajuster-annoter-graphe.md`.
 * Le moteur ne connaît que la géométrie et les gestes : les règles d'édition
 * sont dans `@actograph/core`, l'écriture dans le front.
 */
import type { Container } from 'pixi.js';
import type {
  AdjustCategory,
  AdjustMark,
  AdjustSegment,
  AnnotationStyle,
  CoveredRow,
  DisplayModeEnum,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import type { PlotHit } from '../utils/plot-hit-test.utils';

export type GraphToolId = 'view' | 'adjust' | 'annotate';
export type AnnotationToolKind = 'note' | 'zone';
/** Sorte et aspect des prochaines annotations ; une option absente garde sa valeur. */
export interface AnnotationToolOptions {
  annotationKind?: AnnotationToolKind;
  annotationStyle?: Partial<AnnotationStyle>;
}

/** Cibles de l'outil Ajuster, calculées par `buildAdjustModel` (`@actograph/core`). */
export interface AdjustTargets {
  marks: AdjustMark[];
  segments: AdjustSegment[];
  categories: AdjustCategory[];
}

export interface AdjustOptions {
  /** Accrochage d'un instant pendant un glisser. Absent : l'instant est gardé tel quel, borné. */
  snapTime?: (ms: number, ctx: { msPerPixel: number; min: number; max: number; fromMs: number; categoryId: string }) => number;
  /** Texte de la bulle de temps. Absent : format de l'axe. */
  formatTime?: (ms: number) => string;
}

/** Une cible à l'écran : le milieu de la poignée ou du cercle, ou celui du corps visible d'un segment. */
export interface AdjustScreenTarget {
  kind: 'mark' | 'segment';
  id: string;
  categoryId: string;
  observableName: string;
  x: number;
  y: number;
  /** Se saisit : ni trop proche d'une autre, ni immobile. */
  offered: boolean;
}

/** Pointeur, en pixels écran relatifs au coin haut gauche du canevas (pixels CSS, repère d'`overlayRoot`). */
export interface ToolPointer {
  pointerId: number;
  pointerType: 'mouse' | 'touch' | 'pen';
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  button: number;
}

/** Où dessiner ce qui vise une ligne du graphe, selon le mode d'affichage du moment. */
export interface RowAnchor {
  /** Ordonnée du trait de l'observable, du milieu du bandeau, ou du haut de la zone. */
  y: number;
  /** Étendue verticale de la catégorie. */
  top: number;
  bottom: number;
  displayMode: DisplayModeEnum;
}

/** Catégorie qui a sa place sur l'axe Y, de haut en bas ; ses lignes d'observables se touchent. */
export interface PlotRow {
  categoryId: string;
  top: number;
  bottom: number;
  /** Une ligne par observable ; vide pour une frise. */
  lines: Array<{ observableName: string; top: number; bottom: number }>;
}

/** Rectangle en pixels écran. */
export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Aspect d'un observable tel que le graphe le dessine. */
export interface SeriesStyle {
  /** Épaisseur du trait d'un état, ou diamètre du point d'un événement, en pixels écran. */
  width: number;
  /** Faux : le bandeau de frise porte un motif. */
  solid: boolean;
}

/** Ce que `PixiApp` offre aux outils et aux calques d'outil. Tout est en pixels écran. */
export interface GraphToolHost {
  /** Racine écran : un calque d'outil y ajoute son conteneur. */
  readonly overlayRoot: Container;
  /**
   * Change à chaque dessin de scène et à chaque mouvement de la vue. Tant qu'il
   * est le même, les positions déjà calculées restent justes.
   */
  getRevision(): number;
  /** Contexte partagé des couches, `null` sans scène. */
  getContext(): GraphContext | null;
  /** Zone du tracé entière, même hors du canevas ; `null` sans scène. */
  getPlotRect(): ScreenRect | null;
  /**
   * Partie du tracé où un relevé est visible : zone du tracé, coupée à la
   * période affichée et au canevas. `null` sans scène ou si rien n'est visible.
   */
  getPlotArea(): ScreenRect | null;
  /** Taille du canevas en pixels écran. */
  getCanvasSize(): { width: number; height: number };
  timeToX(ms: number): number | null;
  xToTime(x: number): number | null;
  msPerPixel(): number | null;
  /** `null` si la catégorie ou l'observable n'est pas affiché (masqué, supprimé). */
  getRowAnchor(categoryId: string, observableName?: string | null): RowAnchor | null;
  /** Catégories affichées sur l'axe Y, de haut en bas : ni masquées, ni en arrière-plan, ni en trait vertical. */
  getPlotRows(): PlotRow[];
  hitTestPlot(x: number, y: number): PlotHit | null;
  /** Couleur de dessin d'un observable (ou de la catégorie). */
  getSeriesColor(categoryId: string, observableName?: string | null): string;
  getSeriesStyle(categoryId: string, observableName: string): SeriesStyle;
  /** Instant jusqu'où un état encore ouvert est dessiné, `null` s'il ne l'est pas. */
  getOpenStateEndMs(): number | null;
  /** Texte d'un instant, dans le format de l'axe. */
  formatTime(ms: number): string;
  getBackgroundColor(): string;
  getFontSize(): number;
  /** Demande une image (une seule par trame, sans reconstruire la scène). */
  requestRender(): void;
  emit(event: string, payload: unknown): void;
  setCursor(cursor: string | null): void;
  /** Une cible est en surbrillance : le repère de survol se tait pour ne pas la cacher. */
  setHoverSuppressed(suppressed: boolean): void;
  /**
   * L'outil prend le geste en cours après coup (fin d'un appui maintenu) :
   * le déplacement du graphe déjà commencé s'arrête, le pointeur est capturé,
   * et la suite du geste ne va qu'à l'outil. Faux si ce pointeur n'est plus actif.
   */
  takeGesture(pointerId: number): boolean;
  /**
   * Appui maintenu en cours : le graphe ne suit plus ce pointeur, pour ne pas
   * glisser sous un doigt qui tremble. Cesse à `releaseHold` ou à la fin du geste.
   */
  holdGesture(pointerId: number): void;
  /** Appui abandonné : le graphe suit de nouveau le pointeur, depuis sa position actuelle. */
  releaseHold(pointerId: number): void;
  /**
   * Toucher : ouvre ou ferme l'infobulle d'annotation dont la pastille est sous
   * le pointeur. Vrai s'il y en a une ; le toucher ne vise alors rien d'autre.
   */
  toggleTooltip(pointer: ToolPointer): boolean;
}

/**
 * Un outil reçoit les gestes avant le déplacement du graphe.
 *
 * - `onPointerDown` rend vrai : l'outil prend le geste tout de suite (souris
 *   sur une cible). Le contrôleur capture le pointeur et neutralise le
 *   déplacement jusqu'au relâchement.
 * - `onPointerDown` rend faux : le graphe se déplace comme dans Consulter.
 *   L'outil continue de recevoir `onPointerMove` et `onPointerUp` du pointeur
 *   principal, et peut prendre le geste plus tard par `host.takeGesture`
 *   (appui maintenu au doigt).
 */
export interface GraphTool {
  readonly id: GraphToolId;
  activate(): void;
  deactivate(): void;
  onPointerDown(pointer: ToolPointer): boolean;
  onPointerMove(pointer: ToolPointer): void;
  onPointerUp(pointer: ToolPointer): void;
  /** Geste interrompu : second doigt, Échap, perte du pointeur. Rien n'est écrit. */
  onPointerCancel(): void;
  /** Souris sans bouton enfoncé : surbrillance et curseur. */
  onHover(pointer: ToolPointer | null): void;
  /** Après un dessin des données : un aperçu relâché a fait son temps. */
  sync(): void;
  /** Les positions ont pu changer sans dessin des données (déplacement, zoom, redimensionnement). */
  syncPositions(): void;
  destroy(): void;
}

// --- Événements émis sur `PixiApp.events` -------------------------------------

export interface AdjustTapEvent {
  target: {
    kind: 'segment' | 'mark' | 'row' | 'dense' | 'none';
    /** Marque (`mark`, `dense`) ou segment. */
    id?: string;
    categoryId?: string;
    observableName?: string;
    /** Instant de la marque (`mark`, `dense`), sinon du point touché. */
    timeMs: number;
  };
  client: { x: number; y: number };
  pointerType: ToolPointer['pointerType'];
}

/** Fin d'un glisser qui a changé quelque chose : une action à écrire. */
export type AdjustDropEvent =
  | { gesture: 'move-mark'; id: string; categoryId: string; toMs: number }
  | { gesture: 'move-segment'; id: string; categoryId: string; deltaMs: number }
  /** `observableName` : observable de la ligne d'arrivée. */
  | { gesture: 'change-row'; id: string; categoryId: string; observableName: string };

export interface AdjustDensityEvent {
  /** Changements et événements désactivés parce que trop rapprochés. */
  disabledCount: number;
  /** Changements et événements qui se saisissent, au sens de `AdjustScreenTarget.offered`. */
  offered: number;
}

export interface AnnotationTapEvent {
  id: string;
  client: { x: number; y: number };
}

export interface AnnotationCreateEvent {
  kind: AnnotationToolKind;
  atMs: number;
  toMs?: number;
  categoryId?: string;
  observableName?: string;
  yRatio?: number;
  /** Lignes dont une zone prend la hauteur. */
  rows?: CoveredRow[];
  /** Hauteur libre d'une flèche ou d'une double flèche. */
  offset?: { dx: number; dy: number };
  client: { x: number; y: number };
}

export interface AnnotationChangeEvent {
  id: string;
  patch: {
    atMs?: number;
    toMs?: number;
    /** `null` : l'annotation n'a plus de ligne (`yRatio` donne sa hauteur). */
    categoryId?: string | null;
    observableName?: string | null;
    yRatio?: number;
    /** Lignes dont la zone prend la hauteur ; `null` : `offset` lui donne une hauteur libre. */
    rows?: CoveredRow[] | null;
    offset?: { dx: number; dy: number };
  };
}
