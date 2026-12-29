/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { computed, reactive, ref } from 'vue';
import { readAnnotations } from '@actograph/core';

/** Vrais composants Quasar dans leur version navigateur (voir chronicle-type-chip.test.ts). */
Object.assign(window, { Vue: jest.requireActual('vue') });
jest.requireActual('../../../node_modules/quasar/dist/quasar.umd.js');
const { Quasar } = window as unknown as { Quasar: any };
jest.mock('quasar', () => (window as unknown as { Quasar: unknown }).Quasar);
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const item = (id: string, at: number, color: string, extra: Record<string, unknown> = {}) =>
  ({ id, kind: 'note', at, text: `Texte ${id}`, color, ...extra });
const mockObservation = reactive({ sharedState: { currentObservation: {} as Record<string, unknown> } });
const mockReadOnly = ref(false);
const mockAnnotations = {
  setHidden: jest.fn(), setLegendName: jest.fn(), setSummary: jest.fn(), restyle: jest.fn(),
  editText: jest.fn(), remove: jest.fn(), highlight: jest.fn(),
};

jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/composables/graph-tools/use-graph-annotations', () => ({
  useGraphAnnotations: () => ({
    ...mockAnnotations,
    readOnly: mockReadOnly,
    state: computed(() => readAnnotations(mockObservation.sharedState.currentObservation.meta)),
  }),
}));
jest.mock('src/composables/graph-tools/use-adjust-summary-text', () => ({
  useAdjustSummaryText: () => ({ formatInstants: (instants: number[]) => ({ texts: instants.map(String) }) }),
}));
// Chargé après Quasar : un `import` passerait avant.
const { default: AnnotationsPanel } = jest.requireActual('./AnnotationsPanel.vue');

const components = Object.fromEntries(Object.entries(Quasar).filter(([name]) => /^Q[A-Z]/.test(name)));
let wrapper: VueWrapper;
const open = async () => {
  wrapper = (mount as (c: unknown, o: unknown) => VueWrapper)(AnnotationsPanel, {
    attachTo: document.body,
    global: { plugins: [[Quasar, { components }]] },
  });
  (wrapper.vm as unknown as { dialogRef: { show(): void } }).dialogRef.show();
  await flushPromises();
};
const all = (testId: string) => [...document.body.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)];
const find = (testId: string) => all(testId)[0];
const groupByColor = async () => {
  find('annotations-by-color').click();
  await flushPromises();
};

/** Saisit dans un champ, puis le quitte. */
const type = async (field: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  field.value = value;
  field.dispatchEvent(new Event('input'));
  field.dispatchEvent(new Event('blur'));
  await flushPromises();
};

beforeEach(() => {
  jest.clearAllMocks();
  mockReadOnly.value = false;
  mockObservation.sharedState.currentObservation = {
    id: 7,
    meta: {
      annotations: {
        items: [item('a', 10, 'red'), item('b', 20, 'blue'), item('c', 30, 'red', { hidden: true })],
        legend: { colors: { blue: 'Calme' } },
      },
    },
  };
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = '';
});

it('range par couleur, avec le nom donné ou celui d’origine', async () => {
  await open();
  await groupByColor();
  const ids = (group: string) => [...find(`annotations-group-${group}`).querySelectorAll('article')]
    .map((article) => article.getAttribute('data-testid'));
  expect(ids('red')).toEqual(['annotations-item-a', 'annotations-item-c']);
  expect(ids('blue')).toEqual(['annotations-item-b']);
  const names = all('annotations-group-name') as HTMLInputElement[];
  expect(names.map((input) => [input.value, input.placeholder])).toEqual([
    ['', 'graphAnnotations.colors.red'], ['Calme', 'graphAnnotations.colors.blue'],
  ]);
});

it('renomme un groupe et le masque ou le montre en entier', async () => {
  await open();
  await groupByColor();
  const name = all('annotations-group-name')[0] as HTMLInputElement;
  await type(name, 'Stress');
  expect(mockAnnotations.setLegendName).toHaveBeenCalledWith('colors', 'red', 'Stress');
  all('annotations-group-toggle')[0].click();
  expect(mockAnnotations.setHidden).toHaveBeenLastCalledWith(['a', 'c'], true);
});

it('le menu d’une annotation la masque', async () => {
  await open();
  expect(find('annotations-item-more').getAttribute('aria-label')).toBe('graphAnnotations.list.actions');
  find('annotations-item-more').click();
  await flushPromises();
  expect(find('annotations-item-toggle').textContent).toContain('graphAnnotations.list.hide');
  find('annotations-item-toggle').click();
  expect(mockAnnotations.setHidden).toHaveBeenLastCalledWith(['a'], true);
});

it('une annotation masquée se montre à nouveau depuis son menu, une autre se supprime', async () => {
  await open();
  all('annotations-item-more')[2].click();
  await flushPromises();
  expect(find('annotations-item-toggle').textContent).toContain('graphAnnotations.list.show');
  find('annotations-item-toggle').click();
  expect(mockAnnotations.setHidden).toHaveBeenLastCalledWith(['c'], false);
  find('annotations-item-delete').click();
  expect(mockAnnotations.remove).toHaveBeenCalledWith('c');
});

it('en lecture seule : on range et on copie, sans rien modifier', async () => {
  mockReadOnly.value = true;
  await open();
  await groupByColor();
  expect((all('annotations-group-name')[0] as HTMLInputElement).readOnly).toBe(true);
  for (const testId of ['annotations-group-toggle', 'annotations-item-more']) {
    expect(find(testId)).toBeUndefined();
  }
  expect((find('annotations-item-style') as HTMLButtonElement).disabled).toBe(true);
  expect([...document.body.querySelectorAll('textarea')].every((field) => field.readOnly)).toBe(true);
  expect(find('annotations-copy')).toBeDefined();
});

it('garde ce qui est saisi quand l’enregistrement échoue, même après avoir fermé la liste', async () => {
  mockAnnotations.setSummary.mockResolvedValue('failed');
  mockAnnotations.editText.mockResolvedValue('failed');
  mockAnnotations.setLegendName.mockResolvedValue('failed');
  await open();
  await groupByColor();
  const fields = () => [
    find('annotations-summary') as HTMLTextAreaElement,
    find('annotations-item-text') as HTMLTextAreaElement,
    find('annotations-group-name') as HTMLInputElement,
  ];
  for (const field of fields()) await type(field, 'Ma saisie');
  // Relu du serveur : la saisie n'est pas remplacée.
  mockObservation.sharedState.currentObservation = { ...mockObservation.sharedState.currentObservation };
  await flushPromises();
  expect(fields().map((field) => field.value)).toEqual(['Ma saisie', 'Ma saisie', 'Ma saisie']);

  wrapper.unmount();
  document.body.innerHTML = '';
  await flushPromises();
  await open();
  await groupByColor();
  expect(fields().map((field) => field.value)).toEqual(['Ma saisie', 'Ma saisie', 'Ma saisie']);
  // Le nouvel essai aboutit.
  for (const write of ['setSummary', 'editText', 'setLegendName'] as const) mockAnnotations[write].mockResolvedValue('written');
  wrapper.unmount();
  await flushPromises();
  document.body.innerHTML = '';
  await open();
  await groupByColor();
  expect(fields()[0].value).toBe('');
});

it('n’écrit rien quand la liste est ouverte puis fermée', async () => {
  await open();
  await groupByColor();
  for (const field of document.body.querySelectorAll('input, textarea')) field.dispatchEvent(new Event('blur'));
  wrapper.unmount();
  await flushPromises();
  for (const write of ['setSummary', 'editText', 'setLegendName'] as const) expect(mockAnnotations[write]).not.toHaveBeenCalled();
});
