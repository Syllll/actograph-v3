/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
/** Suppression d'une catégorie : relevés laissés (Protocole) ou supprimés (Atelier). */
import { flushPromises, shallowMount } from '@vue/test-utils';
import RemoveCategoryModal from './RemoveCategoryModal.vue';

const mockCalls: string[] = [];
const mockRemoveItem = jest.fn(async () => { mockCalls.push('protocole'); return { defaultTemplateCreated: false }; });
const mockRemoveReadings = jest.fn(async (_names: string[]) => { mockCalls.push('relevés'); });
const mockItems = [
  { id: 'poste', name: 'Poste', type: 'category', children: [
    { id: 'c', name: 'Cheffe', type: 'observable' }, { id: 'f', name: 'Fin · Poste', type: 'observable' },
  ] },
  { id: 'lieu', name: 'Lieu', type: 'category', children: [{ id: 'l', name: 'Lyon', type: 'observable' }] },
];
jest.mock('quasar', () => ({ useQuasar: () => ({ notify: jest.fn() }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('@lib-improba/components', () => ({ DDialog: {}, DCancelBtn: {}, DSubmitBtn: {} }));
jest.mock('src/composables/use-observation', () => ({
  useObservation: () => ({
    protocol: { sharedState: { currentProtocol: { id: 1, _items: mockItems } }, methods: { removeItem: mockRemoveItem } },
    readings: { methods: { removeObservableReadings: mockRemoveReadings } },
  }),
}));

const remove = async (props: Record<string, unknown>) => {
  const wrapper = shallowMount(RemoveCategoryModal, {
    props: { modelValue: true, category: mockItems[0] as never, ...props },
    global: { mocks: { $t: (key: string) => key } },
  });
  await (wrapper.vm as unknown as { removeCategory: () => Promise<void> }).removeCategory();
  await flushPromises();
  return wrapper;
};

beforeEach(() => { jest.clearAllMocks(); mockCalls.length = 0; });

it('page Protocole : les relevés restent', async () => {
  await remove({});
  expect(mockRemoveItem).toHaveBeenCalledWith('poste');
  expect(mockRemoveReadings).not.toHaveBeenCalled();
});

it('Atelier : les relevés de la ligne partent après elle, fin comprise', async () => {
  const wrapper = await remove({ removeReadings: true });
  expect(mockCalls).toEqual(['protocole', 'relevés']);
  expect(mockRemoveReadings).toHaveBeenCalledWith(['Cheffe', 'Fin · Poste']);
  expect(wrapper.emitted('category-removed')).toHaveLength(1);
});

it('Atelier : si la suppression échoue, aucun relevé n’est touché', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockRemoveItem.mockRejectedValueOnce(new Error('refus'));
  await remove({ removeReadings: true });
  expect(mockRemoveReadings).not.toHaveBeenCalled();
});
