/**
 * Historique des versions (changelog) d'ActoGraph.
 *
 * Une entrée décrit UNE version, en français et en anglais, pour des
 * utilisateurs non techniques. Les entrées vivent dans `changelog/X.Y.Z.json`
 * à la racine du dépôt ; elles sont embarquées dans l'application et publiées
 * dans un flux public que l'application lit avant d'installer une mise à jour.
 */

/**
 * Où une version a été publiée, d'après les cibles de son tag
 * (`scripts/release-tag.sh`) : `desktop` est le bureau diffusé à tous,
 * `desktop-test` ActoGraph Test, `web` l'application web, `mobile` Android et
 * iOS. Chaque application ne montre que les versions de sa propre cible.
 */
export const CHANGELOG_TARGETS = ['desktop', 'desktop-test', 'web', 'mobile'] as const;
export type ChangelogTarget = (typeof CHANGELOG_TARGETS)[number];

export const CHANGELOG_LANGUAGES = ['fr', 'en'] as const;
export type ChangelogLanguage = (typeof CHANGELOG_LANGUAGES)[number];

/** Rubriques du détail, dans leur ordre d'affichage. */
export const CHANGELOG_DETAIL_KINDS = ['added', 'improved', 'fixed'] as const;
export type ChangelogDetailKind = (typeof CHANGELOG_DETAIL_KINDS)[number];

export interface ChangelogText {
  /** Titre court de la version, sans numéro ni point final. */
  title: string;
  /** Les grandes nouveautés, une phrase par élément. Jamais vide. */
  summary: string[];
  /** Le détail, par rubrique. Une rubrique absente ou vide n'est pas affichée. */
  details: Partial<Record<ChangelogDetailKind, string[]>>;
}

export interface ChangelogEntry extends Record<ChangelogLanguage, ChangelogText> {
  /** Numéro `X.Y.Z`, identique au nom du fichier. */
  version: string;
  /** Date de publication, `AAAA-MM-JJ`. */
  date: string;
  /**
   * Cibles où la version a été publiée, sans doublon. Jamais vide dans un
   * fichier du dépôt ; vide après lecture du flux si aucune cible n'est connue
   * de cette version de l'application, et l'entrée n'est alors montrée à personne.
   */
  targets: ChangelogTarget[];
}

/**
 * Flux public, de la plus récente à la plus ancienne : toutes les entrées, sauf
 * celles réservées à ActoGraph Test, dont seules les dernières sont gardées
 * (voir `scripts/changelog.sh feed`). Le flux ajoute à chaque entrée un champ
 * `channel` (`stable` ou `test`) pour les applications publiées avant les
 * cibles ; il n'est plus lu ici.
 */
export interface ChangelogFeed {
  schema: 1;
  entries: ChangelogEntry[];
}

/** Bornes communes aux fichiers du dépôt et au flux lu sur le réseau. */
export const CHANGELOG_LIMITS = {
  // Longueurs en unités UTF-16, comme `String.length` : un emoji compte pour 2.
  titleLength: 80,
  summaryItems: 6,
  summaryItemLength: 240,
  detailItems: 30,
  detailItemLength: 320,
  targets: 8,
  entries: 500,
} as const;
