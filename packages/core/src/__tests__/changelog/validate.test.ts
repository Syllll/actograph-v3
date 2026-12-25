import {
  CHANGELOG_LIMITS, CHANGELOG_TARGETS, parseChangelogEntries, validateChangelogEntry,
} from '../../changelog';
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
    ['des cibles absentes', { ...base, targets: undefined }, 'targets must be a non-empty list'],
    ['des cibles vides', { ...base, targets: [] }, 'targets must be a non-empty list'],
    ['une cible qui n’est pas une liste', { ...base, targets: 'desktop' }, 'targets must be a non-empty list'],
    ['une cible qui n’est pas un nom', { ...base, targets: ['Desktop Test'] }, 'targets[0] must be a target name'],
    ['une cible en double', { ...base, targets: ['web', 'desktop', 'web'] }, 'targets[2] is listed twice'],
    ['trop de cibles', { ...base, targets: 'abcdefghi'.split('') }, 'targets must not exceed'],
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

  it('compte les longueurs en unités UTF-16', () => {
    const title = (letters: number) => `${'a'.repeat(letters)}😀`;
    expect(validateChangelogEntry(withFr({ title: title(CHANGELOG_LIMITS.titleLength - 2) }))).toEqual([]);
    expect(validateChangelogEntry(withFr({ title: title(CHANGELOG_LIMITS.titleLength - 1) })))
      .toEqual([expect.stringContaining('fr.title must not exceed')]);
  });

  // Mêmes caractères que dans scripts/changelog.test.cjs.
  it.each([0x00, 0x1f, 0x7f, 0x80, 0x85, 0x9f, 0x2028, 0x2029, 0x202a, 0x202e, 0x2066, 0x2069])(
    'refuse le caractère de contrôle %i au milieu d’un texte', (code) => {
      expect(validateChangelogEntry(withFr({ title: `a${String.fromCharCode(code)}b` })))
        .toEqual(['fr.title must be a single line of plain text']);
    });

  it.each([0xa0, 0x2027, 0x202f, 0x2065, 0x206a, 0xfeff])(
    'accepte le caractère %i au milieu d’un texte', (code) => {
      expect(validateChangelogEntry(withFr({ title: `a${String.fromCharCode(code)}b` }))).toEqual([]);
    });

  it.each([0x09, 0x20, 0xa0, 0x1680, 0x2000, 0x200a, 0x2028, 0x202f, 0x205f, 0x3000, 0xfeff])(
    'refuse l’espace %i en bord de texte', (code) => {
      const space = String.fromCharCode(code);
      for (const title of [`${space}a`, `a${space}`])
        expect(validateChangelogEntry(withFr({ title }))).toEqual(['fr.title must not be empty or padded']);
    });

  it('accepte chaque cible connue, seule ou avec les autres', () => {
    for (const target of CHANGELOG_TARGETS)
      expect(validateChangelogEntry({ ...base, targets: [target] }, { strictKeys: true })).toEqual([]);
    expect(validateChangelogEntry({ ...base, targets: [...CHANGELOG_TARGETS] }, { strictKeys: true })).toEqual([]);
  });

  it('ne refuse une cible inconnue ou l’ancien champ channel qu’en mode strict', () => {
    const value = { ...base, targets: ['desktop', 'web-test'], channel: 'stable' };
    expect(validateChangelogEntry(value)).toEqual([]);
    expect(validateChangelogEntry(value, { strictKeys: true })).toEqual([
      'channel is not a known field',
      'targets[1] must be one of desktop, desktop-test, web, mobile',
    ]);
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

  it('ne garde que les cibles connues, sans écarter l’entrée', () => {
    const future = { ...changelogEntry('3.3.0'), targets: ['web-test', 'web'], channel: 'stable' };
    const unknown = { ...changelogEntry('3.2.0'), targets: ['tv'] };
    expect(parseChangelogEntries([future, unknown]).map((entry) => entry.targets)).toEqual([['web'], []]);
  });

  it('écarte une entrée de l’ancien format, sans cible', () => {
    expect(parseChangelogEntries([{ ...base, targets: undefined, channel: 'stable' }])).toEqual([]);
  });

  it('garde les plus récentes au-delà du plafond, même en ordre croissant', () => {
    const count = CHANGELOG_LIMITS.entries + 20;
    const ascending = Array.from({ length: count }, (_, patch) => changelogEntry(`3.1.${patch}`));
    const kept = versions([...Array(10).fill(null), ...ascending]);
    expect(kept).toHaveLength(CHANGELOG_LIMITS.entries);
    expect(kept[0]).toBe(`3.1.${count - 1}`);
    expect(kept[kept.length - 1]).toBe('3.1.20');
  });

  it.each([null, undefined, 'texte', 3, {}, { entries: {} }])('rend une liste vide pour %j', (value) => {
    expect(parseChangelogEntries(value)).toEqual([]);
  });
});
