import {
  CHANGELOG_DETAIL_KINDS,
  ChangelogEntry,
  ChangelogLanguage,
  ChangelogTarget,
  ChangelogText,
} from './types';
import { compareChangelogVersions, isChangelogVersion } from './versions';

export interface ChangelogAudience {
  /**
   * La cible de l'application qui affiche : elle ne voit que les versions
   * publiées pour elle. ActoGraph Test (`desktop-test`) ne voit donc pas les
   * versions du bureau diffusé à tous, ni l'inverse.
   */
  target: ChangelogTarget;
}

function visible(entry: ChangelogEntry, audience: ChangelogAudience): boolean {
  return entry.targets.includes(audience.target);
}

/**
 * Historique affiché dans une application en version `currentVersion` : ses
 * propres nouveautés et celles des versions antérieures, de la plus récente à
 * la plus ancienne, pour sa cible seulement. Sans numéro valide, rend toutes
 * les versions de la cible.
 */
export function changelogHistory(
  entries: ChangelogEntry[], audience: ChangelogAudience & { currentVersion?: string },
): ChangelogEntry[] {
  const { currentVersion } = audience;
  return entries.filter((entry) => visible(entry, audience) &&
    (!isChangelogVersion(currentVersion) ||
      compareChangelogVersions(entry.version, currentVersion) <= 0));
}

/**
 * Ce qu'apporte une mise à jour de `installedVersion` vers `offeredVersion` :
 * les entrées strictement plus récentes que la version installée, jusqu'à la
 * version proposée incluse. Liste vide si un numéro est invalide.
 */
export function changelogForUpdate(
  entries: ChangelogEntry[],
  update: ChangelogAudience & { installedVersion: string; offeredVersion: string },
): ChangelogEntry[] {
  const { installedVersion, offeredVersion } = update;
  if (!isChangelogVersion(installedVersion) || !isChangelogVersion(offeredVersion)) return [];
  return entries.filter((entry) => visible(entry, update) &&
    compareChangelogVersions(entry.version, installedVersion) > 0 &&
    compareChangelogVersions(entry.version, offeredVersion) <= 0);
}

/** Langue du changelog pour une locale d'interface (`fr`, `fr-FR`, `en-US`…). */
export function changelogLanguage(locale: string): ChangelogLanguage {
  return locale.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

const NO_BREAK_SPACE = '\u00a0';

/**
 * Typographie française : l'espace qui précède `:` `;` `?` `!` `»` et celle qui
 * suit `«` deviennent insécables, pour qu'aucun de ces signes ne se retrouve
 * seul en début ou en fin de ligne. Les fichiers gardent des espaces ordinaires.
 */
function frenchSpacing(line: string): string {
  return line
    .replace(/ ([:;?!»])/g, `${NO_BREAK_SPACE}$1`)
    .replace(/« /g, `«${NO_BREAK_SPACE}`);
}

/** Texte d'une entrée dans la langue de l'interface, prêt à être affiché. */
export function changelogText(entry: ChangelogEntry, locale: string): ChangelogText {
  const language = changelogLanguage(locale);
  const text = entry[language];
  if (language !== 'fr') return text;
  const details: ChangelogText['details'] = {};
  for (const kind of CHANGELOG_DETAIL_KINDS) {
    const lines = text.details[kind];
    if (lines) details[kind] = lines.map(frenchSpacing);
  }
  return {
    title: frenchSpacing(text.title),
    summary: text.summary.map(frenchSpacing),
    details,
  };
}
