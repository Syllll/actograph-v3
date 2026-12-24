/**
 * Outils du graphe (Consulter, Ajuster, Annoter) : contrat entre `PixiApp`,
 * le contrôleur d'outils et les calques d'outil.
 *
 * Voir `docs/plans/20261224-ajuster-annoter-graphe.md`, section 5.2.
 * Le moteur ne connaît que la géométrie et les gestes : les règles d'édition
 * sont dans `@actograph/core`, l'écriture dans le front.
 */
import type { Container } from 'pixi.js';
import type {
  AdjustCategory,
  AdjustMark,
  AdjustSegment,
  DisplayModeEnum,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import type { GraphRowLayout } from '../types/row-layout';
import type { PlotHit } from '../utils/plot-hit-test.utils';

export type GraphToolId = 'view' | 'adjust' | 'annotate';
export type AnnotationToolKind = 'note' | 'zone';

/** Cibles de l'outil Ajuster, calculées par `buildAdjustModel` (`@actograph/core`). */
export interface AdjustTargets {
  marks: AdjustMark[];
  segments: AdjustSegment[];
  categories: AdjustCategory[];
  spans: Array<{ startMs: number; endMs: number | null }>;
}

export interface AdjustOptions {
  /** Accrochage d'un instant pendant un glisser. Absent : l'instant est gardé tel quel, borné. */
  snapTime?: (ms: number, ctx: { msPerPixel: number; min: number; max: number; categoryId: string }) => number;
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
  /** Faux sur un graphe non interactif (mobile, mini-graphe). */
  isInteractive(): boolean;
  /** Contexte partagé des couches, `null` sans scène. */
  getContext(): GraphContext | null;
  /** Zone du tracé et lignes, `null` sans scène. */
  getRowLayout(): GraphRowLayout | null;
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
  /** Appui abandonné : le graphe suit de nouveau le pointeur. */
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
  /**
   * Vrai : l'outil traite lui-même les touchers ; `plotClick` et `eventClick`
   * ne sont pas émis tant qu'il est actif.
   */
  handlesTaps(): boolean;
  onPointerDown(pointer: ToolPointer): boolean;
  onPointerMove(pointer: ToolPointer): void;
  onPointerUp(pointer: ToolPointer): void;
  /** Geste interrompu : second doigt, Échap, perte du pointeur. Rien n'est écrit. */
  onPointerCancel(): void;
  /** Souris sans bouton enfoncé : surbrillance et curseur. */
  onHover(pointer: ToolPointer | null): void;
  /** Après un dessin de scène. */
  sync(): void;
  /** Après une reprojection (déplacement, zoom, étirement). */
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
  /** Nombre de cibles désactivées parce que trop rapprochées. */
  denseGroups: number;
  /** Cibles offertes. */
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
    offset?: { dx: number; dy: number };
  };
}

/**
 * Constantes de la prise en main, réglables ici seulement.
 * Appui maintenu au doigt : une seconde (Sylvain, 24/12/2026 : entre 1 et 1,5 s).
 */
export const GRAB_HOLD_MS = 1000;
/** Tremblement toléré pendant l'appui maintenu. */
export const GRAB_HOLD_TOLERANCE_PX = 12;
export const GRAB_MOUSE_THRESHOLD_PX = 4;
/** Demi-largeur réservée à une cible : deux cibles plus proches sont désactivées toutes les deux. */
export const GRAB_RADIUS_TOUCH_PX = 22;
export const GRAB_RADIUS_MOUSE_PX = 4.5;
/**
 * Autour du point de prise, la cible revient à sa position de départ : ni le
 * tremblement d'un doigt qui se relève, ni un retour au départ n'écrivent rien.
 */
export const GRAB_STILL_TOUCH_PX = 4;
export const GRAB_STILL_MOUSE_PX = 1;
/** Au-delà, un segment pris part à l'horizontale ou à la verticale, pour tout le geste. */
export const GRAB_DIRECTION_PX = 8;
/** Largeur libre minimale du corps d'un segment pour qu'il se saisisse. */
export const GRAB_SEGMENT_MIN_TOUCH_PX = 20;
export const GRAB_SEGMENT_MIN_MOUSE_PX = 8;
/** « Agrandir ici » : la période affichée est divisée par ce facteur autour du point touché. */
export const DENSE_ZOOM_FACTOR = 4;
/** Portée de la bulle, de la pointe et des bords d'une annotation dans l'outil Annoter. */
export const ANNOTATION_HIT_RADIUS_MOUSE_PX = 10;
export const ANNOTATION_HIT_RADIUS_TOUCH_PX = 22;
/** Portée d'une pastille d'infobulle hors de l'outil Annoter : sans gêner les cibles voisines. */
export const TOOLTIP_HIT_RADIUS_MOUSE_PX = 8;
export const TOOLTIP_HIT_RADIUS_TOUCH_PX = 14;
