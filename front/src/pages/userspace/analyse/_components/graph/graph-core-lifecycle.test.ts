/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 *
 * Cycle de vie du cœur du graphe avec le vrai `use-graph` (moteur simulé) :
 * le moteur est partagé au niveau du module, un seul graphe d'analyse est
 * monté à la fois. Monter la page Graphe, la quitter, puis monter le cœur
 * seul sur un autre écran : l'ancien moteur est détruit, ses écouteurs
 * retirés, le nouveau est le seul partagé, et rien ne reste après démontage.
 */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, reactive, ref, type App } from 'vue';
import { Quasar } from 'quasar';
import GraphPage from './Index.vue';
import GraphCore from './GraphCore.vue';
import { useGraph } from './use-graph';
import { useGraphSettings } from './use-graph-settings';

type Item = Record<string, any>;
const mockInstances: MockPixiApp[] = [];

class MockPixiApp {
  listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  destroyed = false;
  initialized = false;
  lastDrawErrors: unknown[] = [];
  events = {
    on: (event: string, fn: (...args: unknown[]) => void) => {
      if (!this.listeners.has(event)) this.listeners.set(event, new Set());
      this.listeners.get(event)!.add(fn);
    },
    off: (event: string, fn: (...args: unknown[]) => void) => { this.listeners.get(event)?.delete(fn); },
  };
  constructor() { mockInstances.push(this); }
  listenerCount() { return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0); }
  async init() { this.initialized = true; }
  isEngineReady() { return this.initialized && !this.destroyed; }
  async settleInitialLayoutFit() { /* rien */ }
  async waitForIdle() { /* rien */ }
  setGraphRenderOptions() {
    // Comme le moteur réel : un moteur créé mais pas initialisé n'a pas d'axes.
    if (!this.initialized) throw new TypeError("Cannot read properties of undefined (reading 'setFontSize')");
  }
  setTimeRange() { return Promise.resolve(); }
  setData() { /* rien */ }
  async setAxisStretch() { /* rien */ }
  async draw() { /* rien */ }
  getDataTimeBounds() { return null; }
  getTimeRange() { return null; }
  getZoomLevel() { return 1; }
  setTool = jest.fn();
  setAnnotations = jest.fn();
  setGhostReadings = jest.fn();
  setAdjustOptions = jest.fn();
  setAdjustTargets = jest.fn();
  setSelectedReadingTime = jest.fn();
  destroy() { this.destroyed = true; this.listeners.clear(); }
}

jest.mock('@actograph/graph', () => ({
  ...jest.requireActual('@actograph/core'),
  ...jest.requireActual('@actograph/graph/utils/svg-document'),
  ...jest.requireActual('@actograph/graph/lib/graph-defaults'),
  ...jest.requireActual('@actograph/graph/types/graph-render-options'),
  PixiApp: function MockPixiAppFactory() { return new MockPixiApp(); },
}));

const mockObservation = reactive({
  sharedState: { currentObservation: null as Item | null, loading: false, readOnlyObservation: null },
  protocol: { sharedState: { currentProtocol: null as Item | null } },
  readings: { sharedState: { currentReadings: [] as Item[] } },
});
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('../graph-customization-drawer/use-graph-customization', () => ({ useGraphCustomization: () => ({}) }));
jest.mock('@services/observations/index.service', () => ({ observationService: { update: jest.fn(async () => ({})) } }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: ref('fr') }) }));
jest.mock('quasar', () => ({ ...jest.requireActual('quasar'), useQuasar: () => ({ notify: jest.fn() }) }));
function mockStub(name: string) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const vue = require('vue');
  return vue.defineComponent({ name, props: ['modelValue', 'dataBounds', 'mode', 'timeZone', 'dateOnly', 'disable', 'analysis'],
    setup: () => () => vue.h('div') });
}
jest.mock('src/components/graph-tools/GraphToolsBar.vue', () => mockStub('GraphToolsBar'));
jest.mock('src/components/graph-tools/GraphDisplayMenu.vue', () => mockStub('GraphDisplayMenu'));
jest.mock('src/components/graph-tools/GraphToolStrip.vue', () => mockStub('GraphToolStrip'));
jest.mock('src/components/ranges/EventPanelHost.vue', () => mockStub('EventPanelHost'));
jest.mock('src/composables/graph-tools/use-adjust-consent', () => ({
  useAdjustConsent: () => ({ request: jest.fn(), asking: ref(false) }),
}));
jest.mock('src/components/graph-tools/AnnotationEditor.vue', () => mockStub('AnnotationEditor'));
jest.mock('./TimeRangeSlider.vue', () => mockStub('TimeRangeSlider'));
jest.mock('@components/student-watermark/Index.vue', () => mockStub('StudentWatermark'));
jest.mock('src/pages/userspace/_components/UnmatchedReadingsBanner.vue', () => mockStub('UnmatchedReadingsBanner'));
jest.mock('src/pages/userspace/_components/MissingEndBanner.vue', () => mockStub('MissingEndBanner'));
jest.mock('src/pages/userspace/_components/ReadingsAfterLastStopBanner.vue', () => mockStub('ReadingsAfterLastStopBanner'));

const mockPreview = ref<Date | null>(null);
jest.mock('src/composables/use-event-panel', () => ({
  ...jest.requireActual('src/composables/use-event-panel'),
  get eventPreview() { return mockPreview; },
}));

const DCanvasStub = defineComponent({
  name: 'DCanvas',
  emits: ['resize'],
  setup: (_, { expose }) => { expose({ canvasRef: document.createElement('canvas') }); return () => h('canvas'); },
});
const global = {
  plugins: [{ install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) }],
  mocks: { $t: (key: string) => key },
  stubs: { DCanvas: DCanvasStub },
};

/** Un autre écran qui monte le cœur seul et pilote un réglage. */
const OtherScreen = defineComponent({
  components: { GraphCore },
  setup() {
    const settings = useGraphSettings();
    return { settings };
  },
  render() {
    return h('div', { class: 'other-screen column' }, [h(GraphCore, { settings: this.settings })]);
  },
});

beforeEach(() => {
  mockInstances.length = 0;
  mockObservation.sharedState.currentObservation = { id: 1, name: 'C', mode: 'calendar', meta: {} };
  mockObservation.protocol.sharedState.currentProtocol = { id: 2, _items: [] };
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('page Graphe puis cœur seul sur un autre écran : un moteur à la fois, nettoyé au démontage', async () => {
  const shared = useGraph().sharedState;
  const page = mount(GraphPage, { global });
  await flushPromises();
  expect(mockInstances).toHaveLength(1);
  const first = mockInstances[0];
  expect(shared.pixiApp).toBe(first);
  expect(shared.ready).toBe(true);
  expect(first.listeners.get('zoom')?.size).toBe(1);
  // Outils branchés une fois le moteur prêt.
  expect(first.setTool).toHaveBeenCalledWith('view', {
    annotationKind: 'note', annotationStyle: { shape: 'frame', color: 'yellow' },
  });
  expect(first.setAnnotations).toHaveBeenCalled();
  expect(first.setGhostReadings).toHaveBeenCalledWith(null);
  // Hors de l'outil Ajuster, aucune cible.
  expect(first.setAdjustOptions).toHaveBeenCalledTimes(1);
  expect(first.setAdjustTargets).toHaveBeenLastCalledWith(null);

  page.unmount();
  await flushPromises();
  expect(first.destroyed).toBe(true);
  expect(first.listenerCount()).toBe(0);
  expect(shared.pixiApp).toBeNull();
  expect(shared.ready).toBe(false);

  const other = mount(OtherScreen, { global });
  await flushPromises();
  expect(mockInstances).toHaveLength(2);
  const second = mockInstances[1];
  expect(second.initialized).toBe(true);
  expect(shared.pixiApp).toBe(second);
  expect(other.find('.canvas-container').exists()).toBe(true);
  expect(other.find('.graph-header').exists()).toBe(false);
  // Réglage piloté sans la barre d'outils.
  (other.vm as unknown as { settings: ReturnType<typeof useGraphSettings> }).settings.methods.setFriezeHeight(26);
  expect(shared.graphRenderOptions.graphFriezeHeight).toBe(26);

  other.unmount();
  await flushPromises();
  expect(second.destroyed).toBe(true);
  expect(shared.pixiApp).toBeNull();
  expect(first.listenerCount()).toBe(0);
});

it('écran suivant créé avant le démontage du précédent : réglages gardés pour le moteur prêt, état partagé au nouveau', async () => {
  const shared = useGraph().sharedState;
  const page = mount(GraphPage, { global });
  await flushPromises();
  const first = mockInstances[0];
  expect(shared.ready).toBe(true);
  // Le second écran est monté pendant que le premier, prêt, l'est encore.
  const other = mount(OtherScreen, { global });
  const second = mockInstances[1];
  expect(shared.pixiApp).toBe(second);
  expect(shared.ready).toBe(false);
  page.unmount();
  expect(first.destroyed).toBe(true);
  expect(shared.pixiApp).toBe(second);
  await flushPromises();
  expect(second.initialized).toBe(true);
  expect(shared.ready).toBe(true);
  other.unmount();
  await flushPromises();
  expect(shared.pixiApp).toBeNull();
});

it('événement en cours de saisie : son trait suit la date, puis disparaît', async () => {
  const other = mount(OtherScreen, { global });
  await flushPromises();
  const [app] = mockInstances;
  mockPreview.value = new Date(1000);
  await flushPromises();
  expect(app.setSelectedReadingTime).toHaveBeenLastCalledWith(1000);
  mockPreview.value = null;
  await flushPromises();
  expect(app.setSelectedReadingTime).toHaveBeenLastCalledWith(null);
  other.unmount();
});
