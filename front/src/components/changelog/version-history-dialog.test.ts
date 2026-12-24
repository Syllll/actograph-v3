/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick, ref } from 'vue';
import type { ChangelogEntry as Entry } from '@actograph/core';
import changelogService from '@services/changelog/index.service';
import VersionHistoryDialog from './VersionHistoryDialog.vue';

const mockLocale = ref('fr');
jest.mock('vue-i18n', () => ({ useI18n: () => ({ locale: mockLocale, t: (key: string) => key }) }));
// La vraie carte, sans charger toute la bibliothèque de composants.
jest.mock('@lib-improba/components', () => ({
  DDialogCard: jest.requireActual('@lib-improba/components/app/modals/DDialogCard.vue').default,
}));

// Vrais composants Quasar : voir `chronicle-type-chip.test.ts`.
Object.assign(window, { Vue: jest.requireActual('vue') });
jest.requireActual('../../../node_modules/quasar/dist/quasar.umd.js');
const { Quasar } = window as unknown as { Quasar: any };
const { QBtn, QCard, QCardSection, QDialog, QExpansionItem, QIcon, QTooltip } = Quasar;

window.scrollTo = jest.fn(); // absent de jsdom, appelé par QDialog à la fermeture

const entry = (version: string): Entry => {
  const text = { title: `Titre ${version}`, summary: ['Résumé'], details: { added: ['Ajouté'] } };
  return { version, date: '2026-12-24', channel: 'stable', fr: text, en: text };
};

let wrapper: VueWrapper;
/** Ouvre le dialogue, comme le plugin Dialog de Quasar ; son contenu est téléporté dans `body`. */
async function open(entries: Entry[]) {
  jest.spyOn(changelogService, 'versionHistory').mockReturnValue(entries);
  wrapper = mount(VersionHistoryDialog as any, {
    attachTo: document.body,
    global: {
      plugins: [[Quasar, { components: { QBtn, QCard, QCardSection, QDialog, QExpansionItem, QIcon, QTooltip } }]],
      stubs: { DIcon: true, DSpace: true },
      mocks: { $t: (key: string, params?: { version: string }) => [key, params?.version].filter(Boolean).join(' ') },
    },
  });
  (wrapper.vm as any).dialogRef.show();
  await nextTick();
  return document.querySelector('.version-history')!;
}
const expanded = (root: Element) =>
  [...root.querySelectorAll('[aria-expanded]')].map((toggle) => toggle.getAttribute('aria-expanded'));

afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

it('dit simplement que l’historique est vide', async () => {
  const history = await open([]);
  expect(history.textContent).toContain('changelog.currentVersion');
  expect(history.textContent).toContain('changelog.historyEmpty');
  expect(history.querySelector('[role=region]')).toBeNull();
});

it('liste les versions dans l’ordre reçu, détails repliés', async () => {
  const history = await open([entry('3.1.16'), entry('3.1.15')]);
  expect([...history.querySelectorAll('h3')].map((title) => title.textContent))
    .toEqual(['Titre 3.1.16', 'Titre 3.1.15']);
  expect(expanded(history)).toEqual(['false', 'false']);
  expect(history.textContent).not.toContain('changelog.historyEmpty');
});

it('ouvre le détail quand il n’y a qu’une version', async () => {
  expect(expanded(await open([entry('3.1.16')]))).toEqual(['true']);
});

it('se ferme avec le bouton Fermer', async () => {
  await open([entry('3.1.16')]);
  const close = [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('common.close'))!;
  expect(wrapper.findComponent(QDialog).emitted('beforeHide')).toBeUndefined();
  close.click();
  expect(wrapper.findComponent(QDialog).emitted('beforeHide')).toHaveLength(1);
});
