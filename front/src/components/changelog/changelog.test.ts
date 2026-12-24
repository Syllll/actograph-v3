/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { nextTick, ref } from 'vue';
import type { ChangelogEntry as Entry } from '@actograph/core';
import { useAvailableUpdate } from 'src/composables/use-available-update';
import changelogService from '@services/changelog/index.service';
import fr from 'src/i18n/fr';
import enUS from 'src/i18n/en-US';
import ChangelogEntry from './ChangelogEntry.vue';
import SoftwareVersion from './SoftwareVersion.vue';
import UpdateNotes from './UpdateNotes.vue';

const mockLocale = ref('fr');
jest.mock('vue-i18n', () => ({ useI18n: () => ({ locale: mockLocale }) }));
jest.mock('./VersionHistoryDialog.vue', () => ({}));
jest.mock('@lib-improba/utils/dialog.utils', () => ({ createDialog: jest.fn() }));

// Vrais composants Quasar : voir `chronicle-type-chip.test.ts`.
Object.assign(window, { Vue: jest.requireActual('vue') });
jest.requireActual('../../../node_modules/quasar/dist/quasar.umd.js');
const { Quasar } = window as unknown as { Quasar: any };

const wrappers: VueWrapper[] = [];
const mountIt = (component: any, props: Record<string, unknown> = {}) => {
  const wrapper = mount(component, {
    props,
    global: {
      plugins: [[Quasar, { components: {
        QBtn: Quasar.QBtn, QExpansionItem: Quasar.QExpansionItem, QSpinner: Quasar.QSpinner,
      } }]],
      mocks: { $t: (key: string, params?: { version: string }) => [key, params?.version].filter(Boolean).join(' ') },
    },
  });
  wrappers.push(wrapper);
  return wrapper;
};
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  mockLocale.value = 'fr';
  jest.restoreAllMocks();
});

const entry = (version = '3.1.15', overrides: Partial<Entry> = {}): Entry => ({
  version, date: '2026-12-24', channel: 'stable',
  fr: { title: 'Titre', summary: ['Résumé <b>brut</b>'], details: { fixed: ['Corrigé'], added: ['Ajouté'], improved: [] } },
  en: { title: 'Title', summary: ['Summary'], details: {} },
  ...overrides,
});

describe('une version', () => {
  it('montre version, date, titre, résumé, puis les rubriques non vides dans l’ordre', () => {
    const wrapper = mountIt(ChangelogEntry, { entry: entry(), detailsOpen: true });
    expect(wrapper.text()).toContain('changelog.version 3.1.15');
    expect(wrapper.find('time').text()).toBe('24 décembre 2026');
    expect(wrapper.find('h3').text()).toBe('Titre');
    expect(wrapper.findAll('h4').map((h) => h.text())).toEqual(['changelog.added', 'changelog.fixed']);
    expect(wrapper.text()).not.toContain('changelog.testVersion');
  });

  it('affiche le texte du réseau tel quel, sans l’interpréter comme du HTML', () => {
    const wrapper = mountIt(ChangelogEntry, { entry: entry() });
    expect(wrapper.text()).toContain('Résumé <b>brut</b>');
    expect(wrapper.find('b').exists()).toBe(false);
  });

  it('détail replié par défaut, ouvert au clic', async () => {
    const wrapper = mountIt(ChangelogEntry, { entry: entry() });
    const toggle = wrapper.find('.changelog-entry__toggle');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    await toggle.trigger('click');
    expect(wrapper.find('.changelog-entry__toggle').attributes('aria-expanded')).toBe('true');
  });

  it('nomme chaque volet avec sa version, sans changer le libellé visible', () => {
    const toggle = mountIt(ChangelogEntry, { entry: entry('3.1.14') }).find('.changelog-entry__toggle');
    expect(toggle.attributes('aria-label')).toBe('changelog.showDetailsOf 3.1.14');
    expect(toggle.find('.q-item__label').text()).toBe('changelog.showDetails');
    for (const { changelog } of [fr, enUS]) {
      expect(changelog.showDetailsOf).toContain('{version}');
      // Le nom accessible reprend le libellé visible (WCAG 2.5.3).
      expect(changelog.showDetailsOf.startsWith(changelog.showDetails)).toBe(true);
    }
  });

  it('suit la langue ; pas de volet sans détail ; pastille de test', async () => {
    const wrapper = mountIt(ChangelogEntry, { entry: entry('3.1.15', { channel: 'test' }) });
    mockLocale.value = 'en-US';
    await nextTick();
    expect(wrapper.find('h3').text()).toBe('Title');
    expect(wrapper.find('time').text()).toBe('December 24, 2026');
    expect(wrapper.find('.changelog-entry__toggle').exists()).toBe(false);
    expect(wrapper.text()).toContain('changelog.testVersion');
  });
});

describe('nouveautés de la mise à jour', () => {
  it('indique la lecture, puis les versions, détail replié', async () => {
    let resolve!: (entries: Entry[]) => void;
    jest.spyOn(changelogService, 'updateNotes')
      .mockReturnValue(new Promise((done) => { resolve = done; }));
    const wrapper = mountIt(UpdateNotes, { version: '3.1.16' });
    const live = wrapper.find('[aria-live="polite"]');
    expect(live.text()).toBe('changelog.notesLoading');
    resolve([entry('3.1.16'), entry('3.1.15')]);
    await flushPromises();
    expect(changelogService.updateNotes).toHaveBeenCalledWith('3.1.16');
    expect(wrapper.findAll('article')).toHaveLength(2);
    // La liste n'est pas annoncée d'un bloc par les lecteurs d'écran.
    expect(live.text()).toBe('');
    expect(wrapper.find('[aria-live] article').exists()).toBe(false);
    expect(wrapper.findAll('article')[0].text()).toContain('3.1.16');
    expect(wrapper.findAll('[aria-expanded="true"]')).toHaveLength(0);
  });

  it('le dit simplement quand il n’y a rien à montrer', async () => {
    jest.spyOn(changelogService, 'updateNotes').mockResolvedValue([]);
    const wrapper = mountIt(UpdateNotes, { version: '3.1.16' });
    await flushPromises();
    expect(wrapper.find('[aria-live="polite"]').text()).toBe('changelog.notesEmpty');
    expect(wrapper.find('[role=region]').exists()).toBe(false);
  });
});

it('l’accueil rappelle une mise à jour remise à plus tard et rouvre la fenêtre', async () => {
  const update = useAvailableUpdate();
  const wrapper = mountIt(SoftwareVersion);
  expect(wrapper.find('[data-testid=version-history]').exists()).toBe(true);
  expect(wrapper.find('[data-testid=available-update]').exists()).toBe(false);

  update.methods.propose('3.1.16');
  expect(update.sharedState.showModal).toBe(true);
  update.sharedState.showModal = false;
  await nextTick();
  const reminder = wrapper.find('[data-testid=available-update]');
  expect(reminder.text()).toContain('changelog.updateAvailable 3.1.16');
  await reminder.trigger('click');
  expect(update.sharedState.showModal).toBe(true);
});
