/**
 * Annotations du graphe, enregistrées dans `meta.annotations` de la chronique.
 *
 * Voir `docs/features/ajuster-annoter-graphe.md`.
 * Lecture tolérante : ce qui n'est pas compris est conservé et réécrit tel quel.
 */
export const ANNOTATIONS_META_KEY = 'annotations';
export const ANNOTATIONS_VERSION = 1;
export const ANNOTATIONS_MAX_ITEMS = 500;
export const ANNOTATION_TEXT_MAX_LENGTH = 500;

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
 * Annotation enregistrée. `text`, `y`, `show` et `offset` peuvent porter une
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
  /** Hauteur relative (0 en haut, 1 en bas du tracé) quand il n'y a pas de ligne. */
  y?: number;
  text: string;
  show?: AnnotationShow;
  /** Décalage de la bulle par rapport à la pointe, en pixels écran. */
  offset?: { dx: number; dy: number };
  /** Champs d'une version plus récente : conservés. */
  [extra: string]: unknown;
}

export interface AnnotationsState {
  v: number;
  visible: boolean;
  items: AnnotationItem[];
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
  text: string;
  show: AnnotationShow;
  offset: { dx: number; dy: number };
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
