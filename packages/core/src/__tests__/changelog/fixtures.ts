import { ChangelogEntry, ChangelogTarget } from '../../changelog';

/** Entrée valide minimale, à modifier dans chaque test. */
export function changelogEntry(version: string, ...targets: ChangelogTarget[]): ChangelogEntry {
  return {
    version,
    date: '2026-12-24',
    targets: targets.length > 0 ? targets : ['desktop'],
    fr: { title: 'Titre', summary: ['Une phrase.'], details: { added: ['Un ajout.'] } },
    en: { title: 'Title', summary: ['A sentence.'], details: {} },
  };
}
