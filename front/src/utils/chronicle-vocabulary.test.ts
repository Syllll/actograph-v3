/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { createApp, defineComponent, h } from 'vue';
import { createI18n } from 'vue-i18n';
import fr from 'src/i18n/fr';
import en from 'src/i18n/en-US';
import {
  resolveVocabularyKey,
  syncChronicleProfile,
  useChronicleVocabulary,
} from 'src/composables/use-chronicle-vocabulary';

type Messages = Record<string, unknown>;

/** Chemins des feuilles d'un objet de messages. */
function leafPaths(node: unknown, prefix = ''): string[] {
  if (typeof node !== 'object' || node === null) return [prefix];
  return Object.entries(node as Messages).flatMap(([key, value]) =>
    leafPaths(value, prefix ? `${prefix}.${key}` : key));
}

function get(messages: Messages, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) =>
    (typeof node === 'object' && node !== null ? (node as Messages)[key] : undefined), messages);
}

/** Monte un composant qui expose `vt` avec de vrais messages. */
function mountVocabulary(locale: 'fr' | 'en-US') {
  const i18n = createI18n({ legacy: false, locale, messages: { fr, 'en-US': en } });
  let api: ReturnType<typeof useChronicleVocabulary> | null = null;
  const app = createApp(defineComponent({
    setup() {
      api = useChronicleVocabulary();
      return () => h('div');
    },
  }));
  app.use(i18n);
  app.mount(document.createElement('div'));
  if (!api) throw new Error('vocabulary not mounted');
  return { api: api as ReturnType<typeof useChronicleVocabulary>, app };
}

afterEach(() => syncChronicleProfile(null));

describe('useChronicleVocabulary', () => {
  it('ne remplace une clé que pour un profil qui la définit', () => {
    const exists = (key: string) => key === 'profileVocabulary.parcours.protocolUi.groups.label';
    expect(resolveVocabularyKey('protocolUi.groups.label', null, exists)).toBe('protocolUi.groups.label');
    expect(resolveVocabularyKey('protocolUi.groups.label', 'parcours', exists))
      .toBe('profileVocabulary.parcours.protocolUi.groups.label');
    expect(resolveVocabularyKey('readingsUi.title', 'parcours', exists)).toBe('readingsUi.title');
  });

  it.each([['fr', fr], ['en-US', en]] as const)('garde les libellés actuels sans profil (%s)', (locale, messages) => {
    const { api, app } = mountVocabulary(locale);
    syncChronicleProfile({ entryMode: 'manual' });
    expect(api.profile.value).toBeNull();
    expect(api.vt('protocolUi.groups.label')).toBe(get(messages as Messages, 'protocolUi.groups.label'));
    expect(api.vt('protocolUi.addCategory')).toBe(get(messages as Messages, 'protocolUi.addCategory'));
    app.unmount();
  });

  it('emploie le vocabulaire Parcours', () => {
    const { api, app } = mountVocabulary('fr');
    syncChronicleProfile({ profile: 'parcours' });
    expect(api.vt('protocolUi.groups.label')).toBe('Grande catégorie');
    expect(api.vt('protocolUi.addCategory')).toBe('Ajouter une sous-catégorie');
    expect(api.vt('rangesUi.category')).toBe('Sous-catégorie');
    expect(api.vt('protocolUi.groups.addCategory', { name: 'Emploi' })).toBe('Ajouter une sous-catégorie dans « Emploi »');
    // Les relevés gardent leur nom.
    expect(api.vt('rangesUi.viewReadings')).toBe(get(fr as Messages, 'rangesUi.viewReadings'));
    app.unmount();
  });

  it.each([['fr', fr], ['en-US', en]] as const)('ne définit que des clés existantes, dans les deux langues (%s)', (_locale, messages) => {
    const overrides = leafPaths(get(messages as Messages, 'profileVocabulary.parcours'));
    expect(overrides.length).toBeGreaterThan(20);
    for (const path of overrides) {
      expect([path, typeof get(messages as Messages, path)]).toEqual([path, 'string']);
      expect([path, typeof get((messages === fr ? en : fr) as Messages, `profileVocabulary.parcours.${path}`)])
        .toEqual([path, 'string']);
    }
  });
});
