/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import ChronicleActionsMenu from 'src/pages/userspace/home/_components/my-observations/ChronicleActionsMenu.vue';
import { chronicleTypeChangeAvailable, requestChronicleTypeChange } from './type-change-request';
import { useChronicleTypeChangeDialog } from './use-type-change-dialog';

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'fr' } }) }));
const mockCreateDialog = jest.fn();
const mockSharedState = { currentObservation: null as { id: number } | null };
jest.mock('@lib-improba/utils/dialog.utils', () => ({ createDialog: (options: unknown) => mockCreateDialog(options) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => ({ sharedState: mockSharedState }) }));
jest.mock('src/composables/use-chronicle-actions', () => ({
  useChronicleActions: () => ({ deletingObservationIds: new Set(), deleteObservation: jest.fn() }),
}));
jest.mock('src/components/chronicle-type/ConvertChronicleDialog.vue', () => ({ name: 'ConvertChronicleDialog' }));

const Host = defineComponent({ setup() { useChronicleTypeChangeDialog(); return () => h('div'); } });

beforeEach(() => {
  jest.clearAllMocks();
  mockSharedState.currentObservation = { id: 7 };
});

it('la demande ouvre un seul dialogue, tant que l’espace utilisateur est monté', async () => {
  let close: (value: unknown) => void = () => undefined;
  mockCreateDialog.mockImplementation(() => new Promise((resolve) => { close = resolve; }));
  expect(chronicleTypeChangeAvailable.value).toBe(false);
  const wrapper = mount(Host);
  expect(chronicleTypeChangeAvailable.value).toBe(true);

  requestChronicleTypeChange();
  requestChronicleTypeChange();
  expect(mockCreateDialog).toHaveBeenCalledTimes(1);
  expect(mockCreateDialog.mock.calls[0][0].component.name).toBe('ConvertChronicleDialog');

  close(false);
  await flushPromises();
  requestChronicleTypeChange();
  expect(mockCreateDialog).toHaveBeenCalledTimes(2);

  wrapper.unmount();
  expect(chronicleTypeChangeAvailable.value).toBe(false);
  requestChronicleTypeChange();
  expect(mockCreateDialog).toHaveBeenCalledTimes(2);
});

it('sans chronique ouverte, rien ne s’ouvre', () => {
  mockSharedState.currentObservation = null;
  const wrapper = mount(Host);
  requestChronicleTypeChange();
  expect(mockCreateDialog).not.toHaveBeenCalled();
  wrapper.unmount();
});

it('menu d’une chronique de la liste : « Changer de type » seulement pour la chronique ouverte', async () => {
  const slot = { template: '<div><slot /></div>' };
  const mountMenu = (id: number) => mount(ChronicleActionsMenu, {
    props: { observation: { id, name: 'Notes' } },
    global: {
      mocks: { $t: (key: string) => key },
      directives: { closePopup: {} },
      stubs: { QBtn: slot, QMenu: slot, QList: slot, QItem: slot, QItemSection: slot, QIcon: true },
    },
  });
  mockCreateDialog.mockResolvedValue(false);
  const host = mount(Host);
  expect(mountMenu(8).find('[data-testid="change-type"]').exists()).toBe(false);
  await mountMenu(7).find('[data-testid="change-type"]').trigger('click');
  expect(mockCreateDialog).toHaveBeenCalledTimes(1);
  host.unmount();
});
