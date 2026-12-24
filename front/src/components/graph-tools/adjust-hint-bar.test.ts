/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { ref } from 'vue';
import AdjustHintBar from './AdjustHintBar.vue';

const mockTool = ref('adjust');
const mockDense = ref(0);
const mockHas = { touch: false };
const mockObservation = { sharedState: { currentObservation: {} as Record<string, unknown> } };

jest.mock('quasar', () => ({ useQuasar: () => ({ platform: { has: mockHas } }) }));
jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, params?: { count: number }) => (params ? `${key}:${params.count}` : key) }),
}));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/composables/graph-tools/use-graph-tools', () => ({ useGraphTools: () => ({ tool: mockTool }) }));
jest.mock('src/composables/graph-tools/use-graph-adjusting', () => ({ get adjustDenseCount() { return mockDense; } }));

const show = () => mount(AdjustHintBar, { global: { stubs: { QIcon: true } } });
const DIRECT = { mode: 'calendar', meta: {} };
const MANUAL = { mode: 'calendar', meta: { entryMode: 'manual' } };

beforeEach(() => { mockTool.value = 'adjust'; mockDense.value = 0; mockHas.touch = false; });

it('absent hors de l’outil Ajuster', () => {
  mockTool.value = 'view';
  expect(show().find('.adjust-hint-bar').exists()).toBe(false);
});

it.each([
  [false, DIRECT, 'graphTools.hint.mouseMenu'],
  [false, MANUAL, 'graphTools.hint.mouseEditor'],
  [true, DIRECT, 'graphTools.hint.touchMenu'],
  [true, MANUAL, 'graphTools.hint.touchEditor'],
])('aide selon le pointeur (doigt : %s) et le type de chronique', (touch, observation, key) => {
  mockHas.touch = touch;
  mockObservation.sharedState.currentObservation = observation;
  expect(show().get('[data-testid=adjust-hint]').text()).toBe(key);
});

it('compte les points trop rapprochés, seulement s’il y en a', async () => {
  const wrapper = show();
  expect(wrapper.find('[data-testid=adjust-dense-hint]').exists()).toBe(false);
  mockDense.value = 3;
  await wrapper.vm.$nextTick();
  expect(wrapper.get('[data-testid=adjust-dense-hint]').text()).toBe('graphTools.hint.dense:3');
});
