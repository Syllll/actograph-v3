import { ChangelogChannel, ChangelogEntry } from '../../changelog';

/** Entrée valide minimale, à modifier dans chaque test. */
export function changelogEntry(version: string, channel: ChangelogChannel = 'stable'): ChangelogEntry {
  return {
    version,
    date: '2026-12-24',
    channel,
    fr: { title: 'Titre', summary: ['Une phrase.'], details: { added: ['Un ajout.'] } },
    en: { title: 'Title', summary: ['A sentence.'], details: {} },
  };
}
