/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { Quasar } from 'quasar';
import { nextTick, ref, type App } from 'vue';
import { createI18n } from 'vue-i18n';
import en from 'src/i18n/en-US';
import fr from 'src/i18n/fr';
import MergeObservationsDialog from './MergeObservationsDialog.vue';

const mockMerge = jest.fn();
const mockDialogOK = jest.fn();

jest.mock('quasar', () => ({
  ...jest.requireActual('quasar'),
  useDialogPluginComponent: Object.assign(() => ({
    dialogRef: ref(null),
    onDialogHide: jest.fn(),
    onDialogOK: mockDialogOK,
    onDialogCancel: jest.fn(),
  }), { emits: ['ok', 'hide'] }),
}));

jest.mock('@lib-improba/components', () => ({
  DDialogCard: {
    props: ['submitDisable', 'submitLabel'],
    emits: ['submit'],
    template: '<section><slot /><button :disabled="submitDisable" @click="$emit(\'submit\')">{{ submitLabel }}</button></section>',
  },
}));

jest.mock('@services/observations/index.service', () => ({
  observationService: {
    findAllForCurrentUser: async () => [{ id: 1, name: 'Source A' }, { id: 2, name: 'Source B' }],
    merge: (options: unknown) => mockMerge(options),
  },
}));

let wrapper: VueWrapper;

const openDialog = async (secondId = 2, locale = 'fr') => {
  wrapper = mount(MergeObservationsDialog, {
    global: {
      plugins: [
        { install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) },
        createI18n({ legacy: false, locale, messages: { fr, en } }),
      ],
      stubs: { QDialog: { template: '<div><slot /></div>' } },
    },
  });
  await flushPromises();
  const [first, second] = wrapper.findAllComponents({ name: 'QSelect' });
  first.vm.$emit('update:modelValue', 1);
  second.vm.$emit('update:modelValue', secondId);
  await wrapper.get('input[placeholder]').setValue('  Chronique fusionnée  ');
  await wrapper.get('textarea').setValue('  Description  ');
};

/** Comme sur le web : la réponse seule, sans la marque des erreurs Axios. */
const requestFailed = (status: number, data: unknown) => Object.assign(
  new Error(`Request failed with status code ${status}`),
  { response: { status, data } },
);

beforeEach(() => {
  mockMerge.mockReset();
  mockDialogOK.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  wrapper?.unmount();
  jest.restoreAllMocks();
});

it('explains a conflict in the selected language and retains all inputs for retry', async () => {
  const mergedObservation = { id: 3, name: 'Chronique fusionnée' };
  mockMerge
    .mockRejectedValueOnce(requestFailed(409, {
      code: 'MERGE_OBSERVABLE_CONFLICT',
      message: 'Un observable en double',
      observableName: 'Écouter',
      categoryNames: ['Activité', 'Contexte'],
    }))
    .mockResolvedValueOnce(mergedObservation);

  await openDialog(2, 'en');
  await wrapper.get('button').trigger('click');
  await flushPromises();

  const error = wrapper.get('[role="alert"]').text();
  expect(error).toContain('Differences in how the protocols define “Écouter”');
  expect(error).toContain('continuous or discrete');
  expect(error).toContain('Activité, Contexte');
  expect(error).not.toContain('409');
  expect(mockDialogOK).not.toHaveBeenCalled();

  await wrapper.get('button').trigger('click');
  await flushPromises();

  const expectedOptions = {
    sourceObservationId1: 1,
    sourceObservationId2: 2,
    name: 'Chronique fusionnée',
    description: 'Description',
  };
  expect(mockMerge.mock.calls).toEqual([[expectedOptions], [expectedOptions]]);
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  expect(mockDialogOK).toHaveBeenCalledWith(mergedObservation);
});

it.each([
  [409, { message: 'Un observable existe déjà dans cette catégorie.' }, 'Un observable existe déjà dans cette catégorie.'],
  [409, { code: 'MERGE_TIME_BASIS_MISMATCH', message: '' }, 'Une chronique en dates et une chronique au chronomètre ne peuvent pas être fusionnées.'],
  [409, { code: 'MERGE_MISSING_END', chronicleName: 'Source B', message: '' }, 'La chronique « Source B » n’a pas de relevé de fin. Ajoutez-le avant de fusionner.'],
  [500, { message: 'Internal server error' }, ''],
])('uses a readable fallback for an HTTP %s response', async (status, data, detail) => {
  mockMerge.mockRejectedValueOnce(requestFailed(status, data));
  await openDialog();
  await wrapper.get('button').trigger('click');
  await flushPromises();
  expect(wrapper.get('[role="alert"]').text()).toBe(`Erreur lors de la fusion des chroniques${detail}`);
});

it('explains that two different sources are required before submitting', async () => {
  await openDialog(1);
  const second = wrapper.findAllComponents({ name: 'QSelect' })[1];
  expect(second.props('error')).toBe(true);
  expect(second.get('[role="alert"]').text()).toBe('Veuillez sélectionner deux chroniques différentes');
  expect(wrapper.get('button').attributes()).toHaveProperty('disabled');
  expect(mockMerge).not.toHaveBeenCalled();

  second.vm.$emit('update:modelValue', 2);
  await nextTick();
  expect(second.props('error')).toBe(false);
  expect(second.props('errorMessage')).toBeUndefined();
  expect(wrapper.get('button').attributes()).not.toHaveProperty('disabled');
});
