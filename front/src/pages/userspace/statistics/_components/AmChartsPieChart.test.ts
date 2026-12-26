/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';

const mockRoot = jest.fn();
const mockColors = jest.fn();
const mockNode = (): Record<string, unknown> => {
  const node: Record<string, unknown> = {
    set: jest.fn(), setThemes: jest.fn(), dispose: jest.fn(), dataItems: [],
    data: { setAll: jest.fn() }, template: { setAll: jest.fn() }, getIndex: () => node,
    push: (child: unknown) => child,
  };
  for (const key of ['container', 'children', 'series', 'labels', 'slices']) node[key] = node;
  return node;
};
jest.mock('@amcharts/amcharts5', () => ({
  Root: { new: (...args: unknown[]) => { mockRoot(...args); return mockNode(); } },
  ColorSet: { new: (_root: unknown, options: { colors: unknown[] }) => mockColors(options.colors) },
  Legend: { new: () => mockNode() },
  color: (value: string) => value,
  percent: (value: number) => value,
}));
jest.mock('@amcharts/amcharts5/percent', () => ({
  PieChart: { new: () => mockNode() }, PieSeries: { new: () => mockNode() },
}));
jest.mock('@amcharts/amcharts5/plugins/exporting', () => ({ Exporting: { new: () => ({}) } }));
jest.mock('@amcharts/amcharts5/themes/Animated', () => ({ __esModule: true, default: { new: () => ({}) } }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: jest.requireActual('vue').ref('fr') }) }));
jest.mock('src/composables/use-app-resume', () => ({ useAppResume: jest.fn(), onChartsRefresh: () => jest.fn() }));
jest.mock('src/composables/use-chart-image-export', () => ({
  useChartImageExport: () => ({ exportSelection: {}, exportFormatOptions: [], runExport: jest.fn() }),
}));

import AmChartsPieChart from './AmChartsPieChart.vue';

const show = (data: Array<{ label: string; value: number; durationLabel: string }>, colors: string[]) =>
  mount(AmChartsPieChart, {
    props: { data, colors },
    global: { directives: { 'close-popup': {} }, stubs: { QBtn: true, QMenu: true, QTooltip: true } },
  });
const noData = '[data-test=chart-no-data]';

beforeEach(() => jest.clearAllMocks());

// Une liste de couleurs vide faisait boucler amCharts : « Erreur inattendue ».
it.each([
  ['aucune part, aucune couleur', [], []],
  ['une part de durée nulle', [{ label: 'Assis', value: 0, durationLabel: '0s' }], ['#111111']],
])('%s : « Aucune donnée », aucun diagramme à 100 %%', (_case, data, colors) => {
  const wrapper = show(data, colors);
  expect(wrapper.find(noData).text()).toBe('statisticsUi.chartNoData');
  expect(mockRoot).not.toHaveBeenCalled();
  expect(mockColors).not.toHaveBeenCalled();
});

it('dessine dès qu’il y a une durée, avec les couleurs du moment', async () => {
  const wrapper = show([], []);
  await wrapper.setProps({ data: [{ label: 'Assis', value: 100, durationLabel: '1min' }], colors: ['#222222'] });
  expect(wrapper.find(noData).exists()).toBe(false);
  expect(mockRoot).toHaveBeenCalledTimes(1);
  expect(mockColors).toHaveBeenLastCalledWith(['#222222']);
});
