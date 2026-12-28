/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { nextTick, reactive, ref } from 'vue';
import { showAdjustFeedback } from 'src/composables/graph-tools/use-adjust-feedback';
import GraphToolStrip from './GraphToolStrip.vue';

const mockTool = ref('adjust');
const mockDisabled = ref(0);
const mockQuasar = reactive({ platform: { is: { mobile: false } }, screen: { width: 1440 } });
const mockObservation = { sharedState: { currentObservation: {} as Record<string, unknown> } };

const mockNotify = jest.fn((_options: unknown) => () => undefined);
jest.mock('quasar', () => ({
  useQuasar: () => mockQuasar,
  Notify: { create: (options: unknown) => mockNotify(options) },
}));
jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, params?: { count: number }) => (params ? `${key}:${params.count}` : key) }),
}));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/composables/graph-tools/use-graph-tools', () => ({
  useGraphTools: () => ({
    tool: mockTool, annotationKind: ref('note'), disabledTargetCount: mockDisabled,
    annotationStyle: ref({ shape: 'frame', color: 'yellow' }), setAnnotationStyle: jest.fn(),
  }),
}));
jest.mock('src/composables/graph-tools/use-annotations-panel', () => ({ toggleAnnotationsPanel: jest.fn() }));
jest.mock('src/composables/graph-tools/use-original-readings', () => ({
  useOriginalReadings: () => ({ hasOriginal: ref(false), keepsOriginal: ref(false) }),
}));
jest.mock('./OriginalReadingsItems.vue', () => ({ render: () => null }));
jest.mock('./GraphSegmented.vue', () => ({ render: () => null }));

const DIRECT = { mode: 'calendar', meta: {} };
const MANUAL = { mode: 'calendar', meta: { entryMode: 'manual' } };
const show = () => mount(GraphToolStrip, { global: { stubs: { QIcon: true, QBtn: true, QMenu: true, QList: true, QTooltip: { template: '<i class="tip"><slot /></i>' } } } });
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

it('absent avec Consulter', () => {
  mockTool.value = 'view';
  expect(show().find('.graph-tool-strip').exists()).toBe(false);
});

it.each([
  [false, DIRECT, 'graphTools.hint.mouseMenu'],
  [false, MANUAL, 'graphTools.hint.mouseEditor'],
  [true, DIRECT, 'graphTools.hint.touchMenu'],
  [true, MANUAL, 'graphTools.hint.touchEditor'],
])('avant tout appui, selon l’appareil (mobile : %s) et le type de chronique', (mobile, observation, key) => {
  mockQuasar.platform.is.mobile = mobile;
  mockObservation.sharedState.currentObservation = observation;
  const hint = show().get('[data-testid=adjust-hint]');
  expect(hint.get('.tip').text()).toBe(key);
  expect(hint.text()).toContain(mobile ? 'graphTools.hint.touchLine' : 'graphTools.hint.mouseLine');
});

it('compte les points trop rapprochés, seulement s’il y en a', async () => {
  const wrapper = show();
  expect(wrapper.find('[data-testid=adjust-dense-hint]').exists()).toBe(false);
  mockDisabled.value = 3;
  await nextTick();
  expect(wrapper.get('[data-testid=adjust-dense-hint]').text()).toContain('graphTools.hint.denseShort:3');
  expect(wrapper.get('[data-testid=adjust-dense-hint] .tip').text()).toBe('graphTools.hint.dense:3');
});

it('fenêtre étroite : une seule phrase courte à la fois', async () => {
  mockQuasar.screen.width = 412;
  const wrapper = show();
  expect(wrapper.text()).toContain('graphTools.hint.mouseShort');
  mockDisabled.value = 3;
  await nextTick();
  expect(wrapper.text()).toContain('graphTools.hint.denseShort:3');
  expect(wrapper.find('[data-testid=adjust-hint]').exists()).toBe(false);
});

it('montre le message d’un ajustement à la place des conseils, puis les rend', async () => {
  jest.useFakeTimers();
  const wrapper = show();
  const action = jest.fn();
  const feedback = { message: '« Cuisine » déplacé', actionLabel: 'Annuler', action };
  const message = () => wrapper.find('[data-testid=graph-adjust-feedback]');
  showAdjustFeedback(feedback);
  await nextTick();
  expect(mockNotify).not.toHaveBeenCalled();
  expect(message().text()).toContain('« Cuisine » déplacé');
  expect(wrapper.find('[data-testid=adjust-hint]').exists()).toBe(false);
  jest.advanceTimersByTime(6000);
  await nextTick();
  expect(message().exists()).toBe(false);
  expect(wrapper.find('[data-testid=adjust-hint]').exists()).toBe(true);

  // Fermé avant l'heure ; un message plus récent n'est pas fermé par l'ancien.
  const dismiss = showAdjustFeedback(feedback);
  showAdjustFeedback({ ...feedback, message: 'Suivant' });
  dismiss();
  await nextTick();
  expect(message().text()).toContain('Suivant');

  // Sans bandeau Ajuster à l'écran : une notification.
  mockTool.value = 'view';
  await nextTick();
  showAdjustFeedback(feedback);
  expect(mockNotify).toHaveBeenCalledTimes(1);
  wrapper.unmount();
  jest.useRealTimers();
});

// En dernier : le dernier pointeur vaut pour toute la page, donc pour la suite du fichier.
it('suit le dernier pointeur employé', async () => {
  const wrapper = show();
  const hint = () => wrapper.get('[data-testid=adjust-hint] .tip').text();
  await press('touch');
  expect(hint()).toBe('graphTools.hint.touchMenu');
  await press('mouse');
  expect(hint()).toBe('graphTools.hint.mouseMenu');
  await press('pen');
  expect(hint()).toBe('graphTools.hint.touchMenu');
});
