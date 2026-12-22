/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, ref, type App } from 'vue';
import { Quasar } from 'quasar';
import ApplyProfileDialog from 'src/pages/userspace/protocol/_components/ApplyProfileDialog.vue';
import {
  buildApplyProfileRequest,
  buildStateEndChoiceRows,
  removeProfileMessageKey,
  STATE_END_CHOICE_NEW,
  STATE_END_CHOICE_NONE,
} from './apply-profile-plan';

const mockDialogOK = jest.fn();
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: ref('fr') }) }));
jest.mock('quasar', () => ({
  ...jest.requireActual('quasar'),
  useDialogPluginComponent: Object.assign(() => ({
    dialogRef: ref(null), onDialogHide: jest.fn(), onDialogOK: mockDialogOK, onDialogCancel: jest.fn(),
  }), { emits: ['ok', 'hide'] }),
}));
jest.mock('@lib-improba/components', () => ({
  DDialogCard: defineComponent({
    name: 'DDialogCard',
    emits: ['submit', 'cancel'],
    setup: (_, { slots }) => () => h('section', slots.default?.()),
  }),
}));

// Protocole inventé : un « Poste » avec un observable blanc, un « Lieu »,
// une catégorie qui a déjà sa fin, une catégorie discrète.
const items = [
  {
    id: 'poste', name: 'Poste', type: 'category', action: 'continuous',
    children: [
      { id: 'cheffe', name: 'Cheffe', type: 'observable' },
      { id: 'blanc', name: 'Pause', type: 'observable', graphPreferences: { color: '#FFFFFF' } },
    ],
  },
  { id: 'lieu', name: 'Lieu', type: 'category', action: 'continuous', children: [{ id: 'lyon', name: 'Lyon', type: 'observable' }] },
  {
    id: 'etudes', name: 'Études', type: 'category', action: 'continuous', meta: { explicitEnd: true },
    children: [{ id: 'fin', name: 'Fin · Études', type: 'observable', meta: { role: 'stateEnd' } }],
  },
  { id: 'faits', name: 'Faits', type: 'category', action: 'discrete', children: [{ id: 'prix', name: 'Prix', type: 'observable' }] },
];

describe('plan d’application du modèle', () => {
  it('liste les catégories continues sans fin et propose l’observable blanc', () => {
    expect(buildStateEndChoiceRows(items)).toEqual([
      {
        categoryId: 'poste', categoryName: 'Poste',
        observables: [{ id: 'cheffe', name: 'Cheffe' }, { id: 'blanc', name: 'Pause' }],
        suggestedObservableId: 'blanc', defaultChoice: 'blanc',
      },
      {
        categoryId: 'lieu', categoryName: 'Lieu',
        observables: [{ id: 'lyon', name: 'Lyon' }],
        suggestedObservableId: null, defaultChoice: STATE_END_CHOICE_NEW,
      },
    ]);
  });

  it('traduit les choix en requête, choix par défaut compris', () => {
    const rows = buildStateEndChoiceRows(items);
    expect(buildApplyProfileRequest(rows, {})).toEqual({
      stateEnds: [{ categoryId: 'poste', observableId: 'blanc' }],
      newStateEndCategoryIds: ['lieu'],
    });
    expect(buildApplyProfileRequest(rows, { poste: STATE_END_CHOICE_NONE, lieu: 'lyon' })).toEqual({
      stateEnds: [{ categoryId: 'lieu', observableId: 'lyon' }],
      newStateEndCategoryIds: [],
    });
    // Un identifiant inconnu n'est jamais envoyé.
    expect(buildApplyProfileRequest(rows, { poste: 'ailleurs', lieu: STATE_END_CHOICE_NONE }))
      .toEqual({ stateEnds: [], newStateEndCategoryIds: [] });
  });
});

describe('dialogue de retrait du modèle', () => {
  it('annonce le rétablissement des réglages seulement quand ils ont été sauvegardés', () => {
    expect(removeProfileMessageKey({ profile: 'parcours', profilePrevious: { entryMode: null } }))
      .toBe('profileUi.removeMessage');
    expect(removeProfileMessageKey({ profile: 'parcours' })).toBe('profileUi.removeMessageNoBackup');
    expect(removeProfileMessageKey(null)).toBe('profileUi.removeMessageNoBackup');
  });
});

describe('ApplyProfileDialog', () => {
  const mountDialog = () => mount(ApplyProfileDialog, {
    props: { rows: buildStateEndChoiceRows(items) },
    global: {
      plugins: [{ install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) }],
      mocks: { $t: (key: string) => key },
      stubs: { QDialog: { template: '<div><slot /></div>' } },
    },
  });

  beforeEach(() => jest.clearAllMocks());

  it('explique d’abord, puis demande les fins, puis renvoie la requête', async () => {
    const wrapper = mountDialog();
    expect(wrapper.find('[data-testid="apply-profile-explain"]').text()).toContain('profileUi.explainNothingDeleted');
    // Le passage en saisie manuelle par dates est annoncé, et le retrait possible.
    expect(wrapper.find('[data-testid="apply-profile-manual-entry"]').text()).toBe('profileUi.explainManualEntry');
    expect(wrapper.find('[data-testid="apply-profile-explain"]').text()).toContain('profileUi.explainRestore');
    wrapper.findComponent({ name: 'DDialogCard' }).vm.$emit('submit');
    await flushPromises();
    expect(mockDialogOK).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="apply-profile-ends"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="apply-profile-choice-poste"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="apply-profile-choice-etudes"]').exists()).toBe(false);
    wrapper.findComponent({ name: 'DDialogCard' }).vm.$emit('submit');
    expect(mockDialogOK).toHaveBeenCalledWith({
      stateEnds: [{ categoryId: 'poste', observableId: 'blanc' }],
      newStateEndCategoryIds: ['lieu'],
    });
    wrapper.unmount();
  });
});
