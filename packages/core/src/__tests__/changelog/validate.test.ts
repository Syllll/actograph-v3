import { CHANGELOG_LIMITS, parseChangelogEntries, validateChangelogEntry } from '../../changelog';
import { changelogEntry } from './fixtures';

const base = changelogEntry('3.1.15');
const withFr = (fr: Record<string, unknown>) => ({ ...base, fr: { ...base.fr, ...fr } });

describe('validateChangelogEntry', () => {
  it('accepte une entrée valide, y compris aux limites', () => {
    expect(validateChangelogEntry(base, { strictKeys: true })).toEqual([]);
    expect(validateChangelogEntry(withFr({
      title: 'a'.repeat(CHANGELOG_LIMITS.titleLength),
      summary: Array(CHANGELOG_LIMITS.summaryItems).fill('a'.repeat(CHANGELOG_LIMITS.summaryItemLength)),
      details: {
        added: [],
        fixed: Array(CHANGELOG_LIMITS.detailItems).fill('a'.repeat(CHANGELOG_LIMITS.detailItemLength)),
      },
    }))).toEqual([]);
  });

  it.each<[string, unknown, string]>([
    ['une valeur nulle', null, 'entry must be an object'],
    ['une liste', [], 'entry must be an object'],
    ['un numéro incomplet', { ...base, version: '3.1' }, 'version must look like'],
    ['une date française', { ...base, date: '24/12/2026' }, 'date must be'],
    ['une date impossible', { ...base, date: '2026-02-30' }, 'date must be'],
    ['un mois impossible', { ...base, date: '2026-13-01' }, 'date must be'],
    ['un canal inconnu', { ...base, channel: 'prod' }, 'channel must be'],
    ['une langue absente', { ...base, en: undefined }, 'en must be an object'],
    ['un titre vide', withFr({ title: '' }), 'fr.title must not be empty'],
    ['un titre entouré d’espaces', withFr({ title: ' a ' }), 'fr.title must not be empty or padded'],
    ['un titre trop long', withFr({ title: 'a'.repeat(CHANGELOG_LIMITS.titleLength + 1) }), 'fr.title must not exceed'],
    ['un retour à la ligne', withFr({ title: 'a\nb' }), 'fr.title must be a single line'],
    ['un résumé vide', withFr({ summary: [] }), 'fr.summary must not be empty'],
    ['un résumé qui n’est pas une liste', withFr({ summary: 'a' }), 'fr.summary must be a list'],
    ['un résumé trop fourni', withFr({ summary: Array(CHANGELOG_LIMITS.summaryItems + 1).fill('a') }), 'fr.summary must not exceed'],
    ['un détail absent', withFr({ details: undefined }), 'fr.details must be an object'],
    ['une rubrique invalide', withFr({ details: { fixed: [1] } }), 'fr.details.fixed[0] must be a string'],
  ])('refuse %s', (_name, value, problem) => {
    expect(validateChangelogEntry(value)).toEqual([expect.stringContaining(problem)]);
  });

  it('ne refuse les champs inconnus qu’en mode strict', () => {
    const value = { ...withFr({ note: 'a', details: { removed: ['a'] } }), extra: true };
    expect(validateChangelogEntry(value)).toEqual([]);
    expect(validateChangelogEntry(value, { strictKeys: true })).toEqual([
      'extra is not a known field',
      'fr.note is not a known field',
      'fr.details.removed is not a known field',
    ]);
  });
});

describe('parseChangelogEntries', () => {
  const versions = (value: unknown) => parseChangelogEntries(value).map((entry) => entry.version);

  it('trie une liste ou un flux de la version la plus récente à la plus ancienne', () => {
    const entries = ['3.1.9', '3.2.0', '3.1.10'].map((version) => changelogEntry(version));
    expect(versions(entries)).toEqual(['3.2.0', '3.1.10', '3.1.9']);
    expect(versions({ schema: 1, entries })).toEqual(['3.2.0', '3.1.10', '3.1.9']);
  });

  it('écarte les entrées invalides et garde la première en cas de doublon', () => {
    const duplicate = { ...base, date: '2020-01-01' };
    expect(parseChangelogEntries([null, { ...base, version: 'x' }, base, duplicate])).toEqual([base]);
  });

  it.each([null, undefined, 'texte', 3, {}, { entries: {} }])('rend une liste vide pour %j', (value) => {
    expect(parseChangelogEntries(value)).toEqual([]);
  });
});
