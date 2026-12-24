/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { reactive } from 'vue';
import { registerChronicleTypeChangeHandler } from 'src/chronicle-types/type-change-request';
import OpenChronicleChip from '../chronicle-identity/OpenChronicleChip.vue';
import ChronicleTypeChip from './ChronicleTypeChip.vue';

const mockSharedState = reactive({ currentObservation: null as Record<string, unknown> | null });
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('src/composables/use-observation', () => ({
  useObservation: () => ({ sharedState: mockSharedState }),
}));

/**
 * Vraies puces Quasar : Jest résout la version serveur, qui ne se monte pas.
 * La version navigateur (UMD) lit `window.Vue` et pose `window.Quasar` ;
 * chemin relatif car `exports` du paquet ne la publie pas.
 */
Object.assign(window, { Vue: jest.requireActual('vue') });
jest.requireActual('../../../node_modules/quasar/dist/quasar.umd.js');
const { Quasar } = window as unknown as { Quasar: any };

const wrappers: VueWrapper[] = [];
const mountChip = (props: Record<string, unknown> = {}, component: any = ChronicleTypeChip) => {
  const wrapper = mount(component, {
    props,
    global: {
      plugins: [[Quasar, { components: { QChip: Quasar.QChip, QIcon: Quasar.QIcon } }]],
      stubs: { QTooltip: { template: '<span class="tooltip"><slot /></span>' } },
    },
  });
  wrappers.push(wrapper);
  return wrapper;
};

afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  mockSharedState.currentObservation = null;
});

describe('puce du type de chronique', () => {
  it.each([
    [{ mode: 'calendar' }, 'direct', 'mdi-binoculars', 'bg-amber-2'],
    [{ mode: 'chronometer' }, 'chronometer', 'mdi-timer-outline', 'bg-blue-2'],
    [{ mode: 'chronometer', videoPath: '/a.mp4' }, 'video', 'mdi-video-outline', 'bg-deep-purple-2'],
    [{ mode: 'calendar', meta: { entryMode: 'manual' } }, 'manual', 'mdi-pencil-outline', 'bg-blue-grey-2'],
    [{ mode: 'calendar', meta: { entryMode: 'manual', chronicleType: 'parcours' } }, 'parcours', 'mdi-timeline-text-outline', 'bg-teal-2'],
  ])('%j : libellé, icône et couleur du type', (observation, type, icon, color) => {
    const wrapper = mountChip({ observation });
    expect(wrapper.text()).toContain(`chronicleTypes.${type}.label`);
    expect(wrapper.html()).toContain(icon);
    expect(wrapper.find('.q-chip').classes()).toContain(color);
  });

  it('suit la chronique ouverte, et ne rend rien sans chronique', async () => {
    const wrapper = mountChip();
    expect(wrapper.find('.q-chip').exists()).toBe(false);
    mockSharedState.currentObservation = { mode: 'chronometer' };
    await flushPromises();
    expect(wrapper.text()).toContain('chronicleTypes.chronometer.label');
  });

  it('en icône seule, le libellé passe en info-bulle et en aria-label', () => {
    const wrapper = mountChip({ observation: { mode: 'calendar' }, iconOnly: true });
    const chip = wrapper.find('.q-chip');
    expect(chip.attributes('aria-label')).toBe('chronicleTypes.direct.label');
    expect(chip.attributes('role')).toBe('img');
    expect(wrapper.find('.chronicle-type-chip__label').exists()).toBe(false);
    expect(wrapper.find('.tooltip').text()).toBe('chronicleTypes.direct.label');
  });

  it('non cliquable : ni focus, ni chevron, ni demande', async () => {
    const handler = jest.fn();
    const unregister = registerChronicleTypeChangeHandler(handler);
    const wrapper = mountChip({ observation: { mode: 'calendar' } });
    const chip = wrapper.find('.q-chip');
    await chip.trigger('click');
    expect(chip.attributes('tabindex')).toBeUndefined();
    expect(wrapper.html()).not.toContain('mdi-chevron-down');
    expect(wrapper.find('.tooltip').exists()).toBe(false);
    expect(wrapper.emitted('change-type')).toBeUndefined();
    expect(handler).not.toHaveBeenCalled();
    unregister();
  });

  it('cliquable : clic, Entrée et Espace demandent le changement de type', async () => {
    const handler = jest.fn();
    const unregister = registerChronicleTypeChangeHandler(handler);
    const wrapper = mountChip({ observation: { mode: 'calendar' }, clickable: true });
    const chip = wrapper.find('.q-chip');
    expect(chip.attributes('tabindex')).toBe('0');
    expect(chip.attributes('role')).toBe('button');
    expect(chip.attributes('aria-label')).toBe('chronicleTypes.direct.label · chronicleTypes.change');
    expect(wrapper.html()).toContain('mdi-chevron-down');
    expect(wrapper.find('.tooltip').text()).toBe('chronicleTypes.change');

    await chip.trigger('click');
    await chip.trigger('keyup', { keyCode: 13 });
    await chip.trigger('keydown', { key: ' ', keyCode: 32 });
    expect(wrapper.emitted('change-type')).toHaveLength(3);
    expect(handler).toHaveBeenCalledTimes(3);

    // Sans gestionnaire (fenêtre détachée), la puce redevient une simple étiquette.
    unregister();
    await flushPromises();
    expect(wrapper.find('.q-chip').attributes('role')).toBeUndefined();
    expect(wrapper.html()).not.toContain('mdi-chevron-down');
    await wrapper.find('.q-chip').trigger('click');
    expect(handler).toHaveBeenCalledTimes(3);
    expect(wrapper.emitted('change-type')).toHaveLength(3);
  });

  it('la puce d’identité montre la chronique ouverte, cliquable', () => {
    const unregister = registerChronicleTypeChangeHandler(jest.fn());
    mockSharedState.currentObservation = { mode: 'calendar' };
    const wrapper = mountChip({}, OpenChronicleChip);
    expect(wrapper.text()).toContain('chronicleTypes.direct.label');
    expect(wrapper.find('.q-chip').attributes('role')).toBe('button');
    unregister();
  });
});
