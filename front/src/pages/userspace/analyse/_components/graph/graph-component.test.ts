/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 *
 * Comportement du graphe d'analyse (restauration des réglages depuis
 * `observation.meta`, persistance, plage visible, zoom, erreurs de dessin,
 * export), fixé avant la séparation du cœur et de la barre d'outils. Les
 * assertions ne doivent pas changer.
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, reactive, ref, shallowReactive, type App } from 'vue';
import { Quasar } from 'quasar';
import GraphComponent from './Index.vue';
import GraphCore from './GraphCore.vue';
import { useGraphSettings } from './use-graph-settings';

const mockNotify = jest.fn();
const mockUpdate = jest.fn();
type Item = Record<string, any>;

const mockObservation = reactive({
  sharedState: { currentObservation: null as Item | null, loading: false, readOnlyObservation: null },
  protocol: { sharedState: { currentProtocol: null as Item | null } },
  readings: { sharedState: { currentReadings: [] as Item[] } },
});

/** PixiApp factice : événements et méthodes appelées par le composant. */
function fakePixiApp() {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  return {
    events: {
      on: jest.fn((event: string, fn: (...args: unknown[]) => void) => {
        listeners.set(event, [...(listeners.get(event) ?? []), fn]);
      }),
      off: jest.fn((event: string, fn: (...args: unknown[]) => void) => {
        listeners.set(event, (listeners.get(event) ?? []).filter((l) => l !== fn));
      }),
      emit: (event: string, ...args: unknown[]) => (listeners.get(event) ?? []).forEach((fn) => fn(...args)),
      count: (event: string) => (listeners.get(event) ?? []).length,
    },
    getZoomLevel: jest.fn(() => 1.5),
    zoomIn: jest.fn(),
    zoomOut: jest.fn(),
    resetView: jest.fn(async () => undefined),
    retryDraw: jest.fn(),
    lastDrawErrors: [] as unknown[],
    exportAsImage: jest.fn(async () => 'data:image/png;base64,AAAA'),
    exportAsSvg: jest.fn(async () => null),
  };
}

const mockGraph = {
  sharedState: shallowReactive({
    pixiApp: null as ReturnType<typeof fakePixiApp> | null,
    loading: false,
    ready: true,
    effectiveTimeRange: null as Item | null,
    dataTimeBounds: null as Item | null,
  }),
  initCalls: 0,
  onCanvasResize: jest.fn(),
  setTimeDisplayFormat: jest.fn(),
  setAxisLabelOptions: jest.fn(),
  setGraphOptions: jest.fn(),
  setAxisStretch: jest.fn(),
  setTimeRange: jest.fn(),
  clearScheduledRedraw: jest.fn(),
  onBeforeRedraw: jest.fn(() => () => undefined),
};

// Le moteur n'est jamais créé ici : seules les fonctions pures du paquet sont chargées.
jest.mock('@actograph/graph', () => ({
  ...jest.requireActual('@actograph/core'),
  ...jest.requireActual('@actograph/graph/utils/svg-document'),
  ...jest.requireActual('@actograph/graph/lib/graph-defaults'),
}));
jest.mock('./use-graph', () => ({
  useGraph: (options?: { init?: unknown }) => {
    if (options?.init) mockGraph.initCalls += 1;
    return mockGraph;
  },
}));
jest.mock('../graph-customization-drawer/use-graph-customization', () => ({ useGraphCustomization: () => ({}) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('@services/observations/index.service', () => ({
  observationService: { update: (...args: unknown[]) => mockUpdate(...args) },
}));
jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, params?: Item) => (params ? `${key}:${JSON.stringify(params)}` : key), locale: ref('fr') }),
}));
jest.mock('quasar', () => ({ ...jest.requireActual('quasar'), useQuasar: () => ({ notify: mockNotify }) }));
function mockStub(name: string) {
  // Chargé dans la fabrique de jest.mock, avant les imports du fichier.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const vue = require('vue');
  return vue.defineComponent({ name, props: ['modelValue', 'dataBounds', 'mode', 'timeZone', 'dateOnly', 'disable', 'analysis'],
    setup: () => () => vue.h('div', { class: `stub-${name}` }) });
}
jest.mock('src/components/graph-tools/GraphToolsBar.vue', () => mockStub('GraphToolsBar'));
// Le contenu du menu « Affichage » est rendu à plat : les réglages restent vérifiables sans l'ouvrir.
jest.mock('src/components/graph-tools/GraphDisplayMenu.vue', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const vue = require('vue');
  return vue.defineComponent({ name: 'GraphDisplayMenu', props: ['density', 'wide'],
    setup: (_: unknown, { slots }: Item) => () => vue.h('div', { class: 'stub-GraphDisplayMenu' }, [slots.start?.(), slots.end?.()]) });
});
jest.mock('src/components/graph-tools/GraphToolStrip.vue', () => mockStub('GraphToolStrip'));
jest.mock('src/components/ranges/EventPanelHost.vue', () => mockStub('EventPanelHost'));
jest.mock('src/composables/graph-tools/use-graph-tools-attachment', () => ({
  useGraphToolsAttachment: () => ({ eventPanel: {} }),
}));
jest.mock('./TimeRangeSlider.vue', () => mockStub('TimeRangeSlider'));
jest.mock('@components/student-watermark/Index.vue', () => mockStub('StudentWatermark'));
jest.mock('src/pages/userspace/_components/UnmatchedReadingsBanner.vue', () => mockStub('UnmatchedReadingsBanner'));
jest.mock('src/pages/userspace/_components/MissingEndBanner.vue', () => mockStub('MissingEndBanner'));
jest.mock('src/pages/userspace/_components/ReadingsAfterLastStopBanner.vue', () => mockStub('ReadingsAfterLastStopBanner'));

let wrapper: VueWrapper;
const vm = () => wrapper.vm as unknown as {
  methods: Record<string, (...args: any[]) => any>;
  state: { zoomLevel: number; categoryDrawErrors: unknown[] };
  axisOptions: Item;
  axisStretch: Item;
  axisLabels: Item;
  exportSelection: Item;
  timeDisplayFormat: string;
};

const DCanvasStub = defineComponent({
  name: 'DCanvas',
  emits: ['resize'],
  setup: (_, { expose }) => { expose({ canvasRef: null }); return () => h('canvas', { class: 'd-canvas-stub' }); },
});

async function mountGraph() {
  wrapper = mount(GraphComponent, {
    props: { drawerWidthPx: 300, showDrawer: true },
    global: {
      plugins: [{ install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) }],
      mocks: { $t: (key: string) => key },
      stubs: { DCanvas: DCanvasStub },
    },
  });
  await flushPromises();
}

/** Laisse passer les promesses en attente (compatible avec les minuteurs simulés). */
const microtasks = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

/**
 * HTML rendu, sans ce qui dépend du fichier source et non de l'écran :
 * attributs de portée CSS (data-v-…), commentaires du gabarit, identifiants
 * aléatoires des champs Quasar.
 */
const html = () => wrapper.html()
  .replace(/ data-v-[0-9a-f]+(="")?/g, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/f_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'f_ID')
  .replace(/\n\s*\n/g, '\n');

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockGraph.initCalls = 0;
  mockGraph.sharedState.pixiApp = fakePixiApp();
  mockGraph.sharedState.ready = true;
  mockGraph.sharedState.loading = false;
  mockGraph.sharedState.effectiveTimeRange = null;
  mockObservation.sharedState.currentObservation = {
    id: 3, name: 'Parcours / test', mode: 'calendar',
    meta: {
      timeDisplayFormat: 'dateOnly', graphXStretch: 2, graphYCompact: 0.5,
      graphTimeRange: { start: '2020-01-01T00:00:00.000Z', end: '2021-01-01T00:00:00.000Z' },
      graphFriezeHeight: 26, graphFriezeLabels: 'auto', graphAxisUnit: 'year',
      categoryGroups: [{ name: 'Emploi', showTitle: true }],
    },
  };
  mockObservation.protocol.sharedState.currentProtocol = null;
  mockObservation.readings.sharedState.currentReadings = [];
  mockUpdate.mockImplementation(async (_id: number, payload: { meta: Item }) =>
    ({ meta: { ...(mockObservation.sharedState.currentObservation?.meta ?? {}), ...payload.meta } }));
});
afterEach(() => {
  wrapper?.unmount();
  jest.useRealTimers();
});

describe('graphe : montage et restauration des réglages', () => {
  it('crée un seul graphe et restaure les réglages de la chronique', async () => {
    await mountGraph();
    expect(mockGraph.initCalls).toBe(1);
    expect(mockGraph.setTimeDisplayFormat).toHaveBeenCalledWith('dateOnly');
    expect(vm().timeDisplayFormat).toBe('dateOnly');
    expect(mockGraph.setAxisStretch).toHaveBeenCalledWith({ x: 2, y: 0.5 });
    expect(mockGraph.setTimeRange).toHaveBeenCalledWith({
      startMs: Date.parse('2020-01-01T00:00:00.000Z'), endMs: Date.parse('2021-01-01T00:00:00.000Z'),
    });
    expect(mockGraph.setGraphOptions).toHaveBeenCalledWith(expect.objectContaining({
      graphAxisUnit: 'year', graphFriezeHeight: 26, graphFriezeLabels: 'auto',
      categoryGroups: [{ name: 'Emploi', showTitle: true }],
    }));
    expect(vm().axisOptions).toEqual(expect.objectContaining({ graphFriezeHeight: 26, graphFriezeLabels: 'auto' }));
  });

  it('rendu inchangé (barre, bandeaux, canevas, réglette)', async () => {
    await mountGraph();
    expect(html()).toMatchSnapshot();
  });
});

describe('graphe : réglages pilotés par la barre', () => {
  it('place réduite : le zoom passe dans « Affichage », sans disparaître', async () => {
    await mountGraph();
    const zoomIn = '[aria-label="graphUi.tooltipZoomIn"]';
    expect(wrapper?.find(`.stub-GraphDisplayMenu ${zoomIn}`).exists()).toBe(false);
    wrapper?.findComponent({ name: 'GraphToolbar' }).findComponent({ name: 'QResizeObserver' }).vm.$emit('resize', { width: 400 });
    await flushPromises();
    expect(wrapper?.findAll(zoomIn)).toHaveLength(1);
    await wrapper?.find(`.stub-GraphDisplayMenu ${zoomIn}`).trigger('click');
    expect(mockGraph.sharedState.pixiApp!.zoomIn).toHaveBeenCalled();
  });

  it('hauteur et étiquettes des frises : appliquées puis enregistrées dans le meta', async () => {
    await mountGraph();
    mockGraph.setGraphOptions.mockClear();
    vm().methods.setFriezeHeight(40);
    vm().methods.setFriezeLabels('off');
    expect(mockGraph.setGraphOptions).toHaveBeenCalledWith({ graphFriezeHeight: 40 });
    expect(mockGraph.setGraphOptions).toHaveBeenCalledWith({ graphFriezeLabels: 'off' });
    await flushPromises();
    // Les deux écritures sont regroupées par la file du meta.
    expect(mockUpdate).toHaveBeenCalledWith(3, { meta: { graphFriezeHeight: 40, graphFriezeLabels: 'off' } });
    expect(mockObservation.sharedState.currentObservation?.meta).toEqual(expect.objectContaining({
      graphFriezeHeight: 40, graphFriezeLabels: 'off',
    }));
    // Même valeur : rien.
    mockUpdate.mockClear();
    vm().methods.setFriezeHeight(40);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('format du temps, étirement et remise à zéro des axes', async () => {
    await mountGraph();
    vm().methods.setTimeDisplayFormat('full');
    expect(mockGraph.setTimeDisplayFormat).toHaveBeenLastCalledWith('full');
    vm().methods.onAxisStretchXChange(1.5);
    expect(mockGraph.setAxisStretch).toHaveBeenLastCalledWith({ x: 1.5 }, { chosen: true });
    // Un cadrage réduit le temps à l'écran : le réglage enregistré reste celui choisi.
    vm().methods.showTimeStretch(1.06);
    vm().methods.onAxisStretchYChange(0.5);
    expect(vm().axisStretch).toEqual({ x: 1.5, y: 0.5 });
    await flushPromises();
    expect(mockUpdate).toHaveBeenCalledWith(3, { meta: { timeDisplayFormat: 'full', graphXStretch: 1.5, graphYCompact: 0.5 } });
    vm().methods.resetAxes();
    expect(vm().axisStretch).toEqual({ x: 1, y: 1 });
    expect(vm().axisLabels).toEqual({ xAxisFontSize: 12, yAxisFontSize: 12, xAxisLabelOrientation: 45 });
    expect(vm().axisOptions).toEqual(expect.objectContaining({ graphFriezeHeight: 40, graphFriezeLabels: 'off' }));
  });

  it('zoom : boutons et événements du moteur', async () => {
    await mountGraph();
    const app = mockGraph.sharedState.pixiApp!;
    expect(vm().state.zoomLevel).toBe(1.5);
    app.getZoomLevel.mockReturnValue(2);
    vm().methods.zoomIn();
    expect(app.zoomIn).toHaveBeenCalled();
    expect(vm().state.zoomLevel).toBe(2);
    app.events.emit('zoom', 3);
    expect(vm().state.zoomLevel).toBe(3);
  });
});

describe('graphe : plage visible et bandeaux', () => {
  it('aperçu sans écriture, validation enregistrée après une pause, export ramené à la plage visible', async () => {
    jest.useFakeTimers();
    await mountGraph();
    vm().exportSelection.timeRange = 'full';
    vm().methods.previewTimeRange({ startMs: 10, endMs: 20 });
    expect(mockGraph.setTimeRange).toHaveBeenLastCalledWith({ startMs: 10, endMs: 20 }, { preview: true });
    vm().methods.setTimeRange({ startMs: 10, endMs: 30 });
    expect(mockGraph.setTimeRange).toHaveBeenLastCalledWith({ startMs: 10, endMs: 30 });
    expect(vm().exportSelection.timeRange).toBe('visible');
    expect(mockUpdate).not.toHaveBeenCalled();
    jest.advanceTimersByTime(500);
    await microtasks();
    expect(mockUpdate).toHaveBeenCalledWith(3, {
      meta: { graphTimeRange: { start: new Date(10).toISOString(), end: new Date(30).toISOString() } },
    });
  });

  it('une plage en attente part au démontage', async () => {
    jest.useFakeTimers();
    await mountGraph();
    vm().methods.setTimeRange(null);
    wrapper.unmount();
    await microtasks();
    expect(mockUpdate).toHaveBeenCalledWith(3, { meta: { graphTimeRange: null } });
  });

  it('erreurs de dessin : bandeau et nouvelle tentative ; écouteurs retirés au changement de moteur', async () => {
    await mountGraph();
    const app = mockGraph.sharedState.pixiApp!;
    expect(wrapper.text()).not.toContain('graphUi.categoryDrawErrorsWarning');
    app.lastDrawErrors = [{ layerId: 'series', message: 'x' }];
    app.events.emit('drawErrors', app.lastDrawErrors);
    await flushPromises();
    expect(wrapper.text()).toContain('graphUi.categoryDrawErrorsWarning');
    vm().methods.retryDraw();
    expect(app.retryDraw).toHaveBeenCalled();
    mockGraph.sharedState.pixiApp = null;
    await flushPromises();
    expect(app.events.count('zoom')).toBe(0);
    expect(app.events.count('drawErrors')).toBe(0);
    expect(vm().state.categoryDrawErrors).toEqual([]);
  });
});

describe('graphe : export', () => {
  it('légende sans protocole : avertit et n’écrit rien', async () => {
    await mountGraph();
    Object.assign(vm().exportSelection, { content: 'legend', format: 'png' });
    await vm().methods.runExport();
    expect(mockNotify).toHaveBeenCalledWith({ type: 'warning', message: 'graphUi.noLegendToExport' });
  });

  it('image du graphe : demande au moteur la plage choisie puis télécharge le fichier', async () => {
    await mountGraph();
    const createObjectURL = jest.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL, revokeObjectURL: jest.fn() });
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    Object.assign(vm().exportSelection, { content: 'graph', format: 'png', transparentBackground: false, timeRange: 'full' });
    await vm().methods.runExport();
    expect(mockGraph.sharedState.pixiApp!.exportAsImage).toHaveBeenCalledWith('png', 0.92, {
      transparentBackground: false, timeRange: 'full',
    });
    expect(click).toHaveBeenCalled();
    expect(mockNotify).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'positive' }));
    click.mockRestore();
  });
});

describe('GraphCore : noms des catégories', () => {
  it('page Graphe : libellés dessinés (option remise à faux à chaque montage)', async () => {
    await mountGraph();
    expect(mockGraph.setGraphOptions).toHaveBeenCalledWith({ hideCategoryLabels: false });
  });

  it('hideCategoryLabels : passé au moteur comme option générale', async () => {
    const settingsHost = defineComponent({
      components: { GraphCore },
      setup: () => ({ settings: useGraphSettings() }),
      template: '<graph-core :settings="settings" hide-category-labels />',
    });
    wrapper = mount(settingsHost, {
      global: {
        plugins: [{ install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) }],
        mocks: { $t: (key: string) => key },
        stubs: { DCanvas: DCanvasStub },
      },
    });
    await flushPromises();
    expect(mockGraph.setGraphOptions).toHaveBeenCalledWith({ hideCategoryLabels: true });
  });
});
