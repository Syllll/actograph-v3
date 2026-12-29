/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount } from '@vue/test-utils';

/** Vrais composants Quasar dans leur version navigateur (voir chronicle-type-chip.test.ts). */
Object.assign(window, { Vue: jest.requireActual('vue') });
jest.requireActual('../../../node_modules/quasar/dist/quasar.umd.js');
const { Quasar } = window as unknown as { Quasar: any };
jest.mock('quasar', () => (window as unknown as { Quasar: unknown }).Quasar);
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('src/composables/use-observation', () => ({
  useObservation: () => ({ sharedState: { currentObservation: { meta: {} } } }),
}));
const { QDialog, QCard, QCardSection, QCardActions, QInput, QCheckbox, QBtn, QIcon, QTooltip } = Quasar;
// Chargé après Quasar : un `import` passerait avant.
const { default: AnnotationEditor } = jest.requireActual('./AnnotationEditor.vue');

const dialog = (wrapper: ReturnType<typeof mount>) =>
  (wrapper.vm as unknown as { dialogRef: { show(): void; hide(): void } }).dialogRef;
const open = async (props: Record<string, unknown> = {}) => {
  const wrapper = mount(AnnotationEditor, {
    props: { kind: 'note', text: 'Avant', shape: 'frame', color: 'yellow', client: { x: 10, y: 10 }, ...props },
    global: {
      plugins: [[Quasar, { components: { QDialog, QCard, QCardSection, QCardActions, QInput, QCheckbox, QBtn, QIcon, QTooltip } }]],
      mocks: { $t: (key: string) => key },
    },
    attachTo: document.body,
  });
  dialog(wrapper).show();
  await flushPromises();
  return wrapper;
};
const find = <T extends Element>(testId: string) =>
  document.body.querySelector<HTMLElement>(`[data-testid="${testId}"]`) as unknown as T;

afterEach(() => { document.body.innerHTML = ''; });

const result = (patch: Record<string, unknown> = {}) => ({
  text: 'Avant', show: 'always', shape: 'frame', color: 'yellow', deleted: false, hidden: false, ...patch,
});

it('toute fermeture rend la saisie, une seule fois', async () => {
  const wrapper = await open();
  const field = document.body.querySelector('textarea') as HTMLTextAreaElement;
  field.value = 'Après';
  field.dispatchEvent(new Event('input'));
  dialog(wrapper).hide();
  await flushPromises();
  expect(wrapper.emitted('ok')).toEqual([[result({ text: 'Après' })]]);
});

it('Ctrl+Entrée valide, « Supprimer » le signale', async () => {
  const first = await open();
  (document.body.querySelector('textarea') as HTMLTextAreaElement)
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true }));
  await flushPromises();
  expect(first.emitted('ok')).toHaveLength(1);
  document.body.innerHTML = '';

  const second = await open({ kind: 'zone' });
  expect(find('annotation-as-pin')).toBeNull();
  find<HTMLButtonElement>('annotation-delete').click();
  await flushPromises();
  expect(second.emitted('ok')).toEqual([[result({ deleted: true })]]);
});

it('forme et couleur choisies sont montrées au fil de la saisie et rendues', async () => {
  const wrapper = await open();
  find<HTMLButtonElement>('annotation-shape-cloud').click();
  find<HTMLButtonElement>('annotation-color-red').click();
  await flushPromises();
  const drafts = wrapper.emitted('draft') as unknown[][];
  expect(drafts[drafts.length - 1]).toEqual([{ text: 'Avant', shape: 'cloud', color: 'red' }]);
  find<HTMLButtonElement>('annotation-validate').click();
  await flushPromises();
  expect(wrapper.emitted('ok')).toEqual([[result({ shape: 'cloud', color: 'red' })]]);
});

it('« Réduire à une pastille » : coché pour une bulle déjà réduite, et rendu', async () => {
  const wrapper = await open();
  expect(find('annotation-as-pin').getAttribute('aria-checked')).toBe('false');
  find<HTMLElement & Element>('annotation-as-pin').click();
  await flushPromises();
  dialog(wrapper).hide();
  await flushPromises();
  expect(wrapper.emitted('ok')).toEqual([[result({ show: 'hover' })]]);
  document.body.innerHTML = '';

  const reduced = await open({ display: 'hover' });
  expect(find('annotation-as-pin').getAttribute('aria-checked')).toBe('true');
  dialog(reduced).hide();
  await flushPromises();
  expect(reduced.emitted('ok')).toEqual([[result({ show: 'hover' })]]);
});

it('le compteur ne se montre qu’à l’approche de la limite', async () => {
  await open({ text: 'a'.repeat(399) });
  expect(document.body.querySelector('.q-field__counter')).toBeNull();
  document.body.innerHTML = '';
  await open({ text: 'a'.repeat(400) });
  expect(document.body.querySelector('.q-field__counter')?.textContent).toBe('400 / 500');
});

it('« Masquer », proposé pour une annotation posée seulement', async () => {
  await open();
  expect(find('annotation-hide')).toBeNull();
  document.body.innerHTML = '';

  const posed = await open({ posed: true });
  find<HTMLButtonElement>('annotation-hide').click();
  await flushPromises();
  expect(posed.emitted('ok')).toEqual([[result({ hidden: true })]]);
});
