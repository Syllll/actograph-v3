import type { ChangelogEntry } from '@actograph/core';

type Target = ChangelogEntry['targets'][number];
function entry(version: string, target: Target | Target[] = 'desktop', title = version): ChangelogEntry {
  const text = { title, summary: ['Une nouveauté.'], details: {} };
  return { version, date: '2026-12-24', targets: [target].flat(), fr: text, en: text };
}
const feed = (...entries: unknown[]) => JSON.stringify({ schema: 1, entries });
const versions = (entries: ChangelogEntry[]) => entries.map(({ version }) => version);

const originalEnv = process.env;
const invoke = jest.fn();

// Les constantes de build sont lues au chargement : un module neuf par cas.
function load({ bundled, installed = '3.1.14', test = false, web = false }: {
  bundled?: string; installed?: string; test?: boolean; web?: boolean;
}) {
  process.env = { ...originalEnv, APP_VERSION: installed };
  delete process.env.CHANGELOG;
  if (bundled !== undefined) process.env.CHANGELOG = bundled;
  jest.resetModules();
  jest.doMock('src/platform/runtime', () => ({ isDesktop: !web, isDesktopTest: test }));
  return require('./index.service').default as typeof import('./index.service').default;
}

beforeEach(() => {
  invoke.mockReset().mockResolvedValue(null);
  Object.assign(globalThis, { window: { api: { invoke } } });
});
afterAll(() => {
  process.env = originalEnv;
  delete (globalThis as { window?: unknown }).window;
});

describe('entrées embarquées', () => {
  it.each([undefined, '', 'pas du JSON', '{}', '[{"version":"3.1.14"}]'])('%j : liste vide', (bundled) => {
    expect(load({ bundled }).bundledEntries()).toEqual([]);
  });

  it('historique : jusqu’à la version utilisée, chaque application ne voit que ses versions', () => {
    const bundled = JSON.stringify([
      entry('3.1.9'), entry('3.1.15'), entry('3.1.14', ['desktop', 'web']), entry('3.1.13', 'web'),
      entry('3.1.12', 'desktop-test'), entry('3.1.10', 'desktop-test'), entry('1.3.7', 'mobile'),
    ]);
    expect(versions(load({ bundled }).versionHistory())).toEqual(['3.1.14', '3.1.9']);
    expect(versions(load({ bundled, test: true }).versionHistory())).toEqual(['3.1.12', '3.1.10']);
    expect(versions(load({ bundled, web: true }).versionHistory())).toEqual(['3.1.14', '3.1.13']);
  });

  it('application web sans version web publiée : historique vide', () => {
    const bundled = JSON.stringify([entry('3.1.14'), entry('3.1.12', 'desktop-test')]);
    expect(load({ bundled, web: true }).versionHistory()).toEqual([]);
  });

  it.each([[{}, 'desktop'], [{ test: true }, 'desktop-test'], [{ web: true }, 'web']])(
    'cible de l’application %j : %s', (options, target) => {
      expect(load(options).target).toBe(target);
    });
});

describe('nouveautés d’une mise à jour', () => {
  it('retient les versions entre celle installée et celle proposée', async () => {
    invoke.mockResolvedValue(feed(
      entry('3.1.17'), entry('3.1.16', ['desktop', 'desktop-test']), entry('3.1.15', 'desktop-test'),
      entry('3.1.14'), entry('3.1.13'),
    ));
    expect(versions(await load({}).updateNotes('3.1.16'))).toEqual(['3.1.16']);
    expect(versions(await load({ test: true }).updateNotes('3.1.16'))).toEqual(['3.1.16', '3.1.15']);
    // Une version publiée pour une autre cible n'est jamais annoncée.
    expect(await load({ test: true, installed: '3.1.16' }).updateNotes('3.1.17')).toEqual([]);
    expect(invoke).toHaveBeenCalledWith('get-changelog-feed');
  });

  it('complète le flux avec les entrées embarquées ; le flux gagne en cas de doublon', async () => {
    invoke.mockResolvedValue(feed(entry('3.1.16', 'desktop', 'du flux')));
    const bundled = JSON.stringify([entry('3.1.16', 'desktop', 'embarquée'), entry('3.1.15')]);
    const notes = await load({ bundled }).updateNotes('3.1.16');
    expect(notes.map(({ fr }) => fr.title)).toEqual(['du flux', '3.1.15']);
  });

  it('ne relit pas le flux pour une version déjà lue ; une autre version le relit', async () => {
    invoke.mockResolvedValue(feed(entry('3.1.17'), entry('3.1.16'), entry('3.1.15')));
    const service = load({});
    expect(versions(await service.updateNotes('3.1.16'))).toEqual(['3.1.16', '3.1.15']);
    expect(versions(await service.updateNotes('3.1.16'))).toEqual(['3.1.16', '3.1.15']);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(versions(await service.updateNotes('3.1.17'))).toEqual(['3.1.17', '3.1.16', '3.1.15']);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['canal en erreur', () => Promise.reject(new Error('IPC'))],
    ['flux indisponible', () => Promise.resolve(null)],
    ['contenu invalide', () => Promise.resolve('<html>404</html>')],
    ['flux sans la version proposée', () => Promise.resolve(feed(entry('3.1.15')))],
  ])('%s : la lecture suivante réessaie', async (_case, answer) => {
    invoke.mockImplementationOnce(answer).mockResolvedValue(feed(entry('3.1.16', 'desktop', 'du flux')));
    // Même quand les entrées embarquées suffisent à répondre.
    const service = load({ bundled: JSON.stringify([entry('3.1.16', 'desktop', 'embarquée')]) });
    expect((await service.updateNotes('3.1.16'))[0].fr.title).toBe('embarquée');
    expect((await service.updateNotes('3.1.16'))[0].fr.title).toBe('du flux');
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('écarte seulement les entrées invalides du flux', async () => {
    invoke.mockResolvedValue(feed({ version: '3.1.16' }, entry('3.1.15')));
    expect(versions(await load({}).updateNotes('3.1.16'))).toEqual(['3.1.15']);
  });

  it.each([null, '<html>404</html>', '[]', 42])('flux inutilisable (%j) : repli sur les entrées embarquées', async (text) => {
    invoke.mockResolvedValue(text);
    const service = load({ bundled: JSON.stringify([entry('3.1.15')]) });
    expect(versions(await service.updateNotes('3.1.15'))).toEqual(['3.1.15']);
  });

  it('canal en erreur, pont absent ou numéro invalide : aucune exception', async () => {
    invoke.mockRejectedValue(new Error('IPC'));
    await expect(load({}).updateNotes('3.1.15')).resolves.toEqual([]);
    await expect(load({}).updateNotes('bientôt')).resolves.toEqual([]);
    Object.assign(globalThis, { window: {} });
    await expect(load({}).updateNotes('3.1.15')).resolves.toEqual([]);
  });
});
