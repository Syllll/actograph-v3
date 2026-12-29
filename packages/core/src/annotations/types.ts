/**
 * Annotations du graphe, enregistrées dans `meta.annotations` de la chronique.
 *
 * Voir `docs/features/ajuster-annoter-graphe.md`.
 * Lecture tolérante : ce qui n'est pas compris est conservé et réécrit tel quel.
 */
import type { AnnotationColor, AnnotationShape } from './style';

export const ANNOTATIONS_META_KEY = 'annotations';
export const ANNOTATIONS_VERSION = 1;
export const ANNOTATIONS_MAX_ITEMS = 500;
export const ANNOTATION_TEXT_MAX_LENGTH = 500;
/** Lignes couvertes gardées à l'écriture : au-delà, aucun protocole lisible. */
export const ANNOTATION_ROWS_MAX = 200;

export const ANNOTATION_KINDS = ['note', 'zone'] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

/** Affichage d'une note : bulle toujours visible, ou pastille dont le texte paraît au survol. */
export type AnnotationShow = 'always' | 'hover';

/**
 * Ligne du graphe visée. L'identifiant sert tant que la chronique reste dans la
 * base ; le nom permet de retrouver la ligne après un passage par un fichier
 * (l'export retire les identifiants).
 */
export interface AnnotationRow {
  categoryId?: string;
  category: string;
  observableId?: string;
  observable?: string;
}

/**
 * Annotation enregistrée. `text`, `y`, `show`, `offset`, `shape`, `color` et `hidden` peuvent porter une
 * valeur non comprise, gardée telle quelle : `resolveAnnotationsForGraph` donne
 * les valeurs à afficher.
 */
export interface AnnotationItem {
  id: string;
  kind: AnnotationKind;
  /** Instant d'ancrage, en millisecondes, dans le repère des relevés. */
  at: number;
  /** Fin d'une zone. */
  to?: number;
  row?: AnnotationRow;
  /**
   * Lignes qu'une zone couvre, quand ce n'est pas toute la catégorie de `row` :
   * chacune est une catégorie entière, ou un seul de ses observables. La zone va
   * de la plus haute à la plus basse de celles qui sont affichées. `row` est
   * toujours la première : une version antérieure ne lit qu'elle. Voir `coveredRows`.
   */
  rows?: AnnotationRow[];
  /** Hauteur relative (0 en haut, 1 en bas du tracé) quand il n'y a pas de ligne. */
  y?: number;
  text: string;
  show?: AnnotationShow;
  /**
   * Décalage de la bulle par rapport à la pointe, en pixels écran. Pour une
   * flèche ou une double flèche posée à une hauteur libre, `dy` est l'écart à sa
   * ligne ; sans décalage, elle prend la hauteur des lignes couvertes.
   */
  offset?: { dx: number; dy: number };
  /** Forme, propre à la sorte (`ANNOTATION_SHAPES`). Absente : celle par défaut. */
  shape?: AnnotationShape;
  /** Absente : la couleur par défaut. */
  color?: AnnotationColor;
  /** Vrai : gardée dans la liste, absente du graphe et des images. */
  hidden?: boolean;
  /** Champs d'une version plus récente : conservés. */
  [extra: string]: unknown;
}

/** Noms que l'utilisateur donne aux formes et aux couleurs, par identifiant. */
export interface AnnotationsLegend {
  shapes: Record<string, string>;
  colors: Record<string, string>;
  /** Champs d'une version plus récente : conservés. */
  [extra: string]: unknown;
}

export interface AnnotationsState {
  v: number;
  visible: boolean;
  items: AnnotationItem[];
  /** Synthèse écrite par l'utilisateur, éventuellement vide. */
  summary: string;
  legend: AnnotationsLegend;
  /** Éléments non compris (sorte inconnue, forme invalide), réécrits tels quels. */
  opaque: unknown[];
  /** Clés inconnues du conteneur, réécrites telles quelles. */
  extra: Record<string, unknown>;
  /** Vrai si `v` dépasse `ANNOTATIONS_VERSION` : on affiche, on n'écrit pas. */
  readOnly: boolean;
}

export type AnnotationsError = 'read-only' | 'limit-reached' | 'unknown-annotation' | 'invalid';

export type AnnotationsResult =
  | { ok: true; state: AnnotationsState }
  | { ok: false; error: AnnotationsError };

/** Ligne couverte par une zone : la catégorie entière, ou un seul observable. */
export interface CoveredRow {
  categoryId: string;
  observableName?: string;
}

/** Annotation prête à dessiner : ligne résolue contre le protocole courant. */
export interface ResolvedAnnotation {
  id: string;
  kind: AnnotationKind;
  atMs: number;
  toMs?: number;
  /** Absent : l'annotation n'a pas de ligne, `yRatio` donne sa hauteur. */
  categoryId?: string;
  observableName?: string;
  yRatio?: number;
  /** Lignes dont une zone prend la hauteur ; absent : une note, tout le tracé ou une hauteur libre. */
  rows?: CoveredRow[];
  text: string;
  show: AnnotationShow;
  offset: { dx: number; dy: number };
  shape: AnnotationShape;
  color: AnnotationColor;
}

/** Un relevé déplacé : les annotations posées exactement dessus le suivent. */
export interface AnnotationReadingMove {
  categoryId: string;
  fromMs: number;
  toMs: number;
}

/** Un segment qui change d'observable : ses annotations changent de ligne. */
export interface AnnotationObservableChange {
  categoryId: string;
  from: string;
  to: string;
  startMs: number;
  /** `null` : segment ouvert. */
  endMs: number | null;
}
