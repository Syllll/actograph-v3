/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount } from '@vue/test-utils';
import { shallowRef } from 'vue';
import { byName, byStart, moved, wholeOrder } from './order';
import OrderDialog from './OrderDialog.vue';

const row = (
  id: number,
  name: string,
  startMs: number | null,
  secondOf: number | null = null,
  timeZone: string | null = 'UTC'
) => ({
  observationId: id,
  secondOf,
  source: { name, startMs, timeZone },
});
const rows = [
  row(1, 'Jour 10', 300),
  row(2, 'Jour 2', 100),
  row(3, 'Jour 2, autre observateur', 100, 2),
  row(4, 'Vidéo', 0, null, null),
  row(5, 'Jour 1', 200),
];
const mockView = shallowRef({ rows });
const mockProject = shallowRef({ groupBy: null, members: rows });
const mockSave = jest.fn();
jest.mock('src/composables/use-projects/data', () => ({
  get view() {
    return mockView;
  },
  get project() {
    return mockProject;
  },
  useProjectData: () => ({ save: mockSave }),
}));
jest.mock('src/composables/use-projects/format', () => ({
  useProjectFormat: () => ({ date: () => '' }),
}));
jest.mock('@lib-improba/components/app/modals', () => ({
  DDialogCard: {
    emits: ['submit', 'cancel'],
    template:
      '<div><slot /><button class="submit" @click="$emit(\'submit\')" /></div>',
  },
}));
jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key, locale: { value: 'fr' } }),
}));

it('puts each other observer after its reference, and forgets no chronicle', () => {
  expect(wholeOrder(rows, [5, 4, 2, 1])).toEqual([5, 4, 2, 3, 1]);
  // One arrived meanwhile, another one left.
  expect(wholeOrder(rows, [5, 9, 2])).toEqual([5, 2, 3, 1, 4]);
  const orphan = [...rows, row(6, 'Seul', 0, 99)];
  expect(wholeOrder(orphan, [1, 2, 4, 5])).toEqual([1, 2, 3, 4, 5, 6]);
});
it('sorts on demand, those without a real time last', () => {
  const counted = rows.filter((r) => !r.secondOf);
  expect(byName(counted, 'fr')).toEqual([5, 2, 1, 4]);
  expect(byStart(counted)).toEqual([2, 5, 1, 4]);
});
it('moves one line, never beyond the ends', () => {
  expect(moved([1, 2, 3], 3, -1)).toEqual([1, 3, 2]);
  expect(moved([1, 2, 3], 1, -1)).toEqual([1, 2, 3]);
  expect(moved([1, 2, 3], 3, 1)).toEqual([1, 2, 3]);
});

const open = async () => {
  const wrapper = mount(OrderDialog, {
    attachTo: document.body,
    props: { modelValue: true },
    global: {
      mocks: {
        $t: (key: string, params?: { name: string }) =>
          key + (params ? ' ' + params.name : ''),
      },
      stubs: {
        QDialog: {
          emits: ['before-show'],
          template: '<div><slot /></div>',
          mounted() {
            (this as never as { $emit: (e: string) => void }).$emit(
              'before-show'
            );
          },
        },
        QBtn: {
          props: ['disable', 'label'],
          template: '<button :disabled="disable">{{ label }}</button>',
        },
      },
    },
  });
  await flushPromises();
  return wrapper;
};
const names = (w: Awaited<ReturnType<typeof open>>) =>
  w.findAll('li b').map((b) => b.text());

beforeEach(() => mockSave.mockReset().mockResolvedValue(true));

it('saves the order only when asked, with the other observers', async () => {
  const w = await open();
  expect(names(w)).toEqual(['Jour 10', 'Jour 2', 'Vidéo', 'Jour 1']);
  await w.get('[aria-label="compare.orderUp Jour 1"]').trigger('click');
  await flushPromises();
  expect(names(w)).toEqual(['Jour 10', 'Jour 2', 'Jour 1', 'Vidéo']);
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'compare.orderUp Jour 1'
  );
  expect(mockSave).not.toHaveBeenCalled();
  await w.get('.submit').trigger('click');
  await flushPromises();
  expect(mockSave.mock.calls[0][0]({ members: rows })).toEqual({
    order: [1, 2, 3, 5, 4],
  });
  expect(w.emitted('update:modelValue')).toEqual([[false]]);
  w.unmount();
});
it('keeps the focus on the line that reaches an end, and saves nothing without a change', async () => {
  const w = await open();
  await w.get('[aria-label="compare.orderUp Jour 2"]').trigger('click');
  await flushPromises();
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'compare.orderDown Jour 2'
  );
  await w.get('[aria-label="compare.orderDown Jour 2"]').trigger('click');
  await w.get('.submit').trigger('click');
  await flushPromises();
  expect(mockSave).not.toHaveBeenCalled();
  expect(w.emitted('update:modelValue')).toEqual([[false]]);
  w.unmount();
});
it('stays open when the order could not be saved', async () => {
  mockSave.mockResolvedValue(false);
  const w = await open();
  await w
    .findAll('button')
    .find((b) => b.text() === 'compare.orderByName')!
    .trigger('click');
  expect(names(w)).toEqual(['Jour 1', 'Jour 2', 'Jour 10', 'Vidéo']);
  await w.get('.submit').trigger('click');
  await flushPromises();
  expect(w.emitted('update:modelValue')).toBeUndefined();
  w.unmount();
});
