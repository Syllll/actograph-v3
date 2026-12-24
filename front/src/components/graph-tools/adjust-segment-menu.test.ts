/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount } from '@vue/test-utils';

/** Vrais composants Quasar dans leur version navigateur (voir annotation-editor.test.ts). */
Object.assign(window, { Vue: jest.requireActual('vue') });
jest.requireActual('../../../node_modules/quasar/dist/quasar.umd.js');
const { Quasar } = window as unknown as { Quasar: any };
jest.mock('quasar', () => (window as unknown as { Quasar: unknown }).Quasar);
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
const { QDialog, QCard, QList, QItem, QItemLabel, QItemSection, QSeparator, QIcon, QBtn, ClosePopup } = Quasar;
// Chargé après Quasar : un `import` passerait avant.
const { default: AdjustSegmentMenu } = jest.requireActual('./AdjustSegmentMenu.vue');

const PROPS = {
  heading: 'Cuisine',
  detail: '10:02:00 à 10:05:00',
  sections: [
    { kind: 'replace', label: 'Remplacer par', options: [{ name: 'Salon', color: '#111111' }] },
    { kind: 'switch', label: 'À partir de 10:03:00, passer à', options: [{ name: 'Jardin', color: '#222222' }] },
  ],
  actions: [{ kind: 'delete', label: 'Supprimer cet état' }, { kind: 'exact', label: 'Dates exactes…' }],
  client: { x: 900, y: 100 },
};

const open = async (props: Record<string, unknown> = {}) => {
  const wrapper = mount(AdjustSegmentMenu, {
    props: { ...PROPS, ...props },
    global: {
      plugins: [[Quasar, {
        components: { QDialog, QCard, QList, QItem, QItemLabel, QItemSection, QSeparator, QIcon, QBtn },
        directives: { ClosePopup },
      }]],
    },
    attachTo: document.body,
  });
  (wrapper.vm as unknown as { dialogRef: { show(): void } }).dialogRef.show();
  await flushPromises();
  return wrapper;
};
const find = (testId: string) =>
  document.body.querySelector<HTMLElement>(`[data-testid="${testId}"]`) as HTMLElement;

beforeAll(() => { window.scrollTo = jest.fn(); });
const setWindow = (width: number, height: number) => {
  Object.assign(Quasar.Screen, { width, height });
};
beforeEach(() => setWindow(1024, 768));
afterEach(() => { document.body.innerHTML = ''; });

it('montre l’état touché, les questions et les actions', async () => {
  await open();
  expect(find('adjust-menu-title').textContent).toBe('Cuisine');
  expect(find('adjust-menu-detail').textContent).toBe('10:02:00 à 10:05:00');
  expect(find('adjust-menu').textContent).toContain('À partir de 10:03:00, passer à');
  expect(find('adjust-menu-zoom')).toBeNull();
});

it.each([
  ['adjust-menu-replace-Salon', { kind: 'replace', observableName: 'Salon' }],
  ['adjust-menu-switch-Jardin', { kind: 'switch', observableName: 'Jardin' }],
  ['adjust-menu-delete', { kind: 'delete' }],
  ['adjust-menu-exact', { kind: 'exact' }],
])('%s rend son choix', async (testId, choice) => {
  const wrapper = await open();
  find(testId).click();
  await flushPromises();
  expect(wrapper.emitted('ok')).toEqual([[choice]]);
});

it('« Agrandir ici » et « Ajouter »', async () => {
  const zoom = await open({ sections: [], actions: [{ kind: 'zoom', label: 'Agrandir ici' }] });
  find('adjust-menu-zoom').click();
  expect(zoom.emitted('ok')).toEqual([[{ kind: 'zoom' }]]);
  document.body.innerHTML = '';
  const add = await open({ sections: [{ kind: 'add', label: 'Ajouter', options: [{ name: 'Rire', color: '#333333' }] }], actions: [] });
  find('adjust-menu-add-Rire').click();
  expect(add.emitted('ok')).toEqual([[{ kind: 'add', observableName: 'Rire' }]]);
});

it('fermer ne rend aucun choix', async () => {
  const wrapper = await open();
  find('adjust-menu-close').click();
  await flushPromises();
  expect(wrapper.emitted('ok')).toBeUndefined();
});

it('inerte à l’ouverture : un double toucher ne choisit pas', async () => {
  jest.useFakeTimers();
  try {
    const wrapper = await open();
    expect(find('adjust-menu').classList).toContain('adjust-menu--arming');
    jest.advanceTimersByTime(400);
    await wrapper.vm.$nextTick();
    expect(find('adjust-menu').classList).not.toContain('adjust-menu--arming');
  } finally {
    jest.useRealTimers();
  }
});

it('près du point sur un écran large, en bas sous 600 px', async () => {
  await open();
  // Pas la place à droite : à gauche du point.
  expect(find('adjust-menu').style.left).toBe('588px');
  expect(find('adjust-menu').style.top).toBe('112px');
  document.body.innerHTML = '';
  setWindow(412, 800);
  await open();
  expect(find('adjust-menu').classList).toContain('adjust-menu--bottom');
  expect(find('adjust-menu').style.left).toBe('');
});
