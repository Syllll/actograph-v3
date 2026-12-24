import { changelogForUpdate, changelogHistory, changelogLanguage, changelogText } from '../../changelog';
import { changelogEntry } from './fixtures';

const entries = [
  changelogEntry('3.2.0', 'stable'),
  changelogEntry('3.1.10', 'test'),
  changelogEntry('3.1.9', 'test'),
  changelogEntry('3.1.3', 'stable'),
];
const versions = (list: typeof entries) => list.map((entry) => entry.version);

describe('changelogHistory', () => {
  it('s’arrête à la version installée', () => {
    expect(versions(changelogHistory(entries, { includeTest: true, currentVersion: '3.1.10' })))
      .toEqual(['3.1.10', '3.1.9', '3.1.3']);
  });

  it('ne montre jamais une version de test au public stable', () => {
    expect(versions(changelogHistory(entries, { includeTest: false, currentVersion: '3.1.10' })))
      .toEqual(['3.1.3']);
  });

  it.each([undefined, 'local'])('montre tout sans numéro valide (%s)', (currentVersion) => {
    expect(versions(changelogHistory(entries, { includeTest: false, currentVersion })))
      .toEqual(['3.2.0', '3.1.3']);
  });
});

describe('changelogForUpdate', () => {
  it('exclut la version installée et inclut la version proposée', () => {
    expect(versions(changelogForUpdate(entries,
      { includeTest: true, installedVersion: '3.1.9', offeredVersion: '3.2.0' })))
      .toEqual(['3.2.0', '3.1.10']);
    expect(versions(changelogForUpdate(entries,
      { includeTest: true, installedVersion: '3.1.3', offeredVersion: '3.1.10' })))
      .toEqual(['3.1.10', '3.1.9']);
  });

  it('écarte les versions de test pour le public stable', () => {
    expect(versions(changelogForUpdate(entries,
      { includeTest: false, installedVersion: '3.1.3', offeredVersion: '3.2.0' })))
      .toEqual(['3.2.0']);
  });

  it.each([['x', '3.2.0'], ['3.1.3', 'x'], ['3.2.0', '3.1.3'], ['3.2.0', '3.2.0']])(
    'rend une liste vide de %s vers %s', (installedVersion, offeredVersion) => {
      expect(changelogForUpdate(entries, { includeTest: true, installedVersion, offeredVersion })).toEqual([]);
    });
});

describe('langue du changelog', () => {
  it.each([['fr', 'fr'], ['fr-FR', 'fr'], ['FR', 'fr'], ['en-US', 'en'], ['de', 'en']])(
    '%s donne %s', (locale, language) => {
      expect(changelogLanguage(locale)).toBe(language);
    });

  it('rend le texte de la langue choisie', () => {
    expect(changelogText(entries[0], 'fr-FR').title).toBe('Titre');
    expect(changelogText(entries[0], 'en-US').title).toBe('Title');
  });

  it('rend insécables les espaces de la ponctuation française, sans toucher aux fichiers', () => {
    const entry = changelogEntry('3.2.0', 'stable');
    entry.fr.title = 'Ajuster : le graphe';
    entry.fr.summary = ['Le bouton « Rétablir » est là ; à vous de jouer !'];
    entry.fr.details = { fixed: ['Une question ?'] };
    entry.en.title = 'Adjust : the graph';
    const text = changelogText(entry, 'fr');
    expect(text.title).toBe('Ajuster\u00a0: le graphe');
    expect(text.summary).toEqual(['Le bouton «\u00a0Rétablir\u00a0» est là\u00a0; à vous de jouer\u00a0!']);
    expect(text.details).toEqual({ fixed: ['Une question\u00a0?'] });
    expect(entry.fr.title).toBe('Ajuster : le graphe');
    expect(changelogText(entry, 'en').title).toBe('Adjust : the graph');
  });
});
