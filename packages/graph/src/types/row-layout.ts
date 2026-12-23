import type { DisplayModeEnum } from '@actograph/core';

/**
 * Une ligne de l'axe Y : titre de groupe ou catégorie (frise ou observables).
 * Les catégories masquées, en arrière-plan ou en trait vertical n'ont pas de
 * ligne et n'apparaissent pas.
 */
export interface GraphRowExtent {
  kind: 'group-title' | 'category';
  /** Catégorie de la ligne (`kind: 'category'`). */
  categoryId?: string;
  /** Groupe du titre, ou groupe de la catégorie quand elle en a un. */
  groupName?: string;
  /** Haut de la ligne. */
  top: number;
  /** Hauteur de la ligne (toujours positive). */
  height: number;
  /** Mode d'affichage effectif de la catégorie ; `null` pour un titre de groupe. */
  displayMode: DisplayModeEnum | null;
}

/**
 * Disposition des lignes du graphe en pixels écran, relatifs au coin haut
 * gauche du canevas (pixels CSS). Voir `PixiApp.getRowLayout()`.
 */
export interface GraphRowLayout {
  /** Zone du tracé : de l'axe Y au bout de l'axe X, de la flèche à l'axe X. */
  plot: { left: number; right: number; top: number; bottom: number };
  /** Lignes de haut en bas. */
  rows: GraphRowExtent[];
}
