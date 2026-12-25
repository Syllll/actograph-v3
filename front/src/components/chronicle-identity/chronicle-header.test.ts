import { flushPromises, mount } from '@vue/test-utils';
import type { App } from 'vue';
import { Quasar } from 'quasar';
import { reactive } from 'vue';
import ChronicleHeader from './ChronicleHeader.vue';

const mockSharedState = reactive<{ currentObservation: Record<string, unknown> | null }>({ currentObservation: null });
const mockUpdate = jest.fn();
const mockCopy = jest.fn();

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('src/composables/use-observation', () => ({
  useObservation: () => ({ sharedState: mockSharedState, methods: { updateObservation: mockUpdate } }),
}));
jest.mock('src/composables/use-chronicle-actions', () => ({
  useChronicleActions: () => ({ saveAsObservation: mockCopy }),
}));

const LONG = 'Préparation de commandes à l’entrepôt nord, équipe du matin, opérateur A, deuxième passage';

const mountHeader = (props = {}, slots = {}) => mount(ChronicleHeader, {
  props,
  slots,
  global: {
    plugins: [{ install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) }],
    mocks: { $t: (key: string) => key },
  },
});

describe('ChronicleHeader', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSharedState.currentObservation = { id: 7, name: LONG, mode: 'calendar' };
  });

  it('affiche le nom entier, le type et la commande de la page ; rien sans chronique', async () => {
    const wrapper = mountHeader({}, { default: '<i data-test="page">page</i>' });
    expect(wrapper.find('h1').text()).toBe(LONG);
    expect(wrapper.text()).toContain('chronicleTypes.direct.label');
    expect(wrapper.find('[data-test=page]').exists()).toBe(true);
    mockSharedState.currentObservation = null;
    await flushPromises();
    expect(wrapper.find('header').exists()).toBe(false);
  });

  it('fait une copie de la chronique ouverte', async () => {
    await mountHeader().find('[data-testid=chronicle-header-copy]').trigger('click');
    expect(mockCopy).toHaveBeenCalledWith();
  });

  it('modifiable, enregistre un nouveau nom sur une seule ligne, et seulement s’il change', async () => {
    const wrapper = mountHeader({ editable: true });
    const field = wrapper.find('textarea');
    expect(field.element.value).toBe(LONG);
    await field.trigger('blur');
    await field.setValue('   ');
    await field.trigger('blur');
    await field.setValue('Abandonné');
    await field.trigger('keydown', { key: 'Escape' });
    await field.trigger('blur');
    expect(mockUpdate).not.toHaveBeenCalled();
    await field.setValue(' Poste 2,\n soir ');
    await field.trigger('blur');
    expect(mockUpdate).toHaveBeenCalledWith(7, { name: 'Poste 2, soir' });
  });
});
