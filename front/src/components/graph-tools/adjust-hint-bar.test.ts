/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { nextTick, reactive, ref } from 'vue';
import AdjustHintBar from './AdjustHintBar.vue';

const mockTool = ref('adjust');
const mockDisabled = ref(0);
const mockQuasar = reactive({ platform: { is: { mobile: false } }, screen: { width: 1440 } });
const mockObservation = { sharedState: { currentObservation: {} as Record<string, unknown> } };

jest.mock('quasar', () => ({ useQuasar: () => mockQuasar }));
jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, params?: { count: number }) => (params ? `${key}:${params.count}` : key) }),
}));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/composables/graph-tools/use-graph-tools', () => ({
  useGraphTools: () => ({ tool: mockTool, disabledTargetCount: mockDisabled }),
}));

const DIRECT = { mode: 'calendar', meta: {} };
const MANUAL = { mode: 'calendar', meta: { entryMode: 'manual' } };
const show = () => mount(AdjustHintBar, { global: { stubs: { QIcon: true } } });
const press = async (pointerType: string) => {
  const event = Object.assign(new Event('pointerdown', { bubbles: true }), { pointerType });
  window.dispatchEvent(event);
  await nextTick();
};

beforeEach(() => {
  mockTool.value = 'adjust';
  mockDisabled.value = 0;
  mockQuasar.platform.is.mobile = false;
  mockQuasar.screen.width = 1440;
  mockObservation.sharedState.currentObservation = DIRECT;
});

it('absent hors de l’outil Ajuster', () => {
  mockTool.value = 'view';
  expect(show().find('.adjust-hint-bar').exists()).toBe(false);
});

it.each([
  [false, DIRECT, 'graphTools.hint.mouseMenu'],
  [false, MANUAL, 'graphTools.hint.mouseEditor'],
  [true, DIRECT, 'graphTools.hint.touchMenu'],
  [true, MANUAL, 'graphTools.hint.touchEditor'],
])('avant tout appui, selon l’appareil (mobile : %s) et le type de chronique', (mobile, observation, key) => {
  mockQuasar.platform.is.mobile = mobile;
  mockObservation.sharedState.currentObservation = observation;
  expect(show().get('[data-testid=adjust-hint]').text()).toBe(key);
});

it('compte les points trop rapprochés, seulement s’il y en a', async () => {
  const wrapper = show();
  expect(wrapper.find('[data-testid=adjust-dense-hint]').exists()).toBe(false);
  mockDisabled.value = 3;
  await nextTick();
  expect(wrapper.get('[data-testid=adjust-dense-hint]').text()).toBe('graphTools.hint.dense:3');
});

it('fenêtre étroite : une seule phrase courte à la fois', async () => {
  mockQuasar.screen.width = 412;
  const wrapper = show();
  expect(wrapper.text()).toBe('graphTools.hint.mouseShort');
  mockDisabled.value = 3;
  await nextTick();
  expect(wrapper.text()).toBe('graphTools.hint.denseShort:3');
});

// En dernier : le dernier pointeur vaut pour toute la page, donc pour la suite du fichier.
it('suit le dernier pointeur employé', async () => {
  const wrapper = show();
  const hint = () => wrapper.get('[data-testid=adjust-hint]').text();
  await press('touch');
  expect(hint()).toBe('graphTools.hint.touchMenu');
  await press('mouse');
  expect(hint()).toBe('graphTools.hint.mouseMenu');
  await press('pen');
  expect(hint()).toBe('graphTools.hint.touchMenu');
});
