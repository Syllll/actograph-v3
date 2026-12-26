/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';

/** Résultat du mode avancé : jamais périmé, toujours décrit par sa propre demande. */
const mockConditional = jest.fn();
const observable = (name: string) => ({ type: 'observable', id: name, name });
const mockItems = () => [
  { type: 'category', id: 'p', name: 'Posture', action: 'continuous', children: [observable('Assis'), observable('Debout')] },
  { type: 'category', id: 'a', name: 'Alarme', action: 'continuous', children: [observable('Active')] },
];
const mockObservation = {
  sharedState: reactive({ currentObservation: { id: 7, meta: undefined } }),
  readings: { sharedState: reactive({ currentReadings: [] }) },
  protocol: { sharedState: reactive({ currentProtocol: { _items: mockItems() } as { _items: unknown[] } }) },
};

jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, values?: Record<string, string>) =>
    key.replace('statisticsUi.', '') + (values ? `(${Object.values(values).join('|')})` : '') }),
}));
jest.mock('@services/observations/statistics.service', () => ({
  statisticsService: { getConditionalStatistics: (...args: unknown[]) => mockConditional(...args) },
}));
jest.mock('@services/observations/index.service', () => ({ observationService: {} }));
jest.mock('@services/observations/protocol.service', () => ({
  protocolService: { parseProtocolItems: (protocol: { _items: unknown[] }) => protocol._items },
}));
jest.mock('@services/observations/protocol-graph-preferences.utils', () => ({
  resolveCategoryGraphColor: () => '#000000', resolveObservableChartColor: () => '#000000',
}));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('@lib-improba/components', () => ({}));
jest.mock('./AmChartsPieChart.vue', () => ({ render: () => null }));
jest.mock('./AmChartsBarChart.vue', () => ({ render: () => null }));

import { useStatistics } from 'src/composables/use-statistics';
import { ConditionOperatorEnum, ObservableStateEnum } from '@services/observations/statistics.interface';
import ConditionalStatisticsView from './ConditionalStatisticsView.vue';

const card = { template: '<div><slot /></div>' };
const show = () => mount(ConditionalStatisticsView, {
  global: { components: { DCard: card, DCardSection: card }, stubs: { QSelect: true, QBtn: true, QBanner: true, QIcon: true, QSpinner: true } },
});
type Vm = {
  state: { targetCategoryId: string | null; conditions: Array<{ observableName: string; state: string }> };
  methods: { calculateConditionalStatistics: () => Promise<void> };
};
const calculate = async (wrapper: ReturnType<typeof show>) => {
  const vm = wrapper.vm as unknown as Vm;
  vm.state.targetCategoryId = 'p';
  vm.state.conditions = [{ observableName: 'Active', state: ObservableStateEnum.ON }];
  await flushPromises();
  await vm.methods.calculateConditionalStatistics();
  await flushPromises();
  return vm;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockObservation.protocol.sharedState.currentProtocol = { _items: mockItems() };
  const { sharedState } = useStatistics();
  sharedState.conditionalStatistics = null;
  sharedState.lastConditionalRequest = null;
  mockConditional.mockImplementation(async (_id: number, request: { conditionGroups: unknown[] }) => ({
    conditions: request.conditionGroups,
    targetCategory: { categoryId: 'p', categoryName: 'Posture', observables: [] },
    filteredDuration: 60_000,
  }));
});

it('au retour sur l’onglet, la dernière demande se recalcule sur les relevés actuels', async () => {
  const first = show();
  await calculate(first);
  first.unmount();
  mockConditional.mockClear();

  const wrapper = show();
  expect(useStatistics().sharedState.conditionalStatistics).toBeNull();
  await flushPromises();
  expect(mockConditional).toHaveBeenCalledTimes(1);
  expect(mockConditional.mock.calls[0][1]).toEqual({
    targetCategoryId: 'p',
    groupOperator: ConditionOperatorEnum.AND,
    conditionGroups: [{
      operator: ConditionOperatorEnum.AND,
      observables: [{ observableName: 'Active', state: ObservableStateEnum.ON }],
    }],
  });
  expect((wrapper.vm as unknown as Vm).state.conditions).toHaveLength(1);
});

it('si un observable de la demande a disparu, son résultat disparaît aussi', async () => {
  const first = show();
  await calculate(first);
  first.unmount();
  mockConditional.mockClear();
  mockObservation.protocol.sharedState.currentProtocol = { _items: mockItems().slice(0, 1) };

  const wrapper = show();
  await flushPromises();
  expect(mockConditional).not.toHaveBeenCalled();
  expect(useStatistics().sharedState.conditionalStatistics).toBeNull();
  expect((wrapper.vm as unknown as Vm).state.targetCategoryId).toBeNull();
});

it('modifier le formulaire ne change pas le titre du résultat déjà affiché', async () => {
  const wrapper = show();
  const vm = await calculate(wrapper);
  const title = 'pieShareTitle(Active conditionIs stateOn|Posture)';
  expect(wrapper.text()).toContain(title);
  vm.state.conditions[0].state = ObservableStateEnum.OFF;
  await flushPromises();
  expect(wrapper.text()).toContain(title);
});

it('des occurrences pendant une pause exclue ne s’annoncent pas comme un résultat vide', async () => {
  const onCount = async (count: number) => {
    mockConditional.mockImplementation(async (_id: number, request: { conditionGroups: unknown[] }) => ({
      conditions: request.conditionGroups,
      targetCategory: { categoryId: 'p', categoryName: 'Posture', observables: [{ observableId: 'Debout', observableName: 'Debout', onDuration: 0, onPercentage: 0, onCount: count }] },
      filteredDuration: 0,
    }));
    const wrapper = show();
    await calculate(wrapper);
    return (wrapper.vm as unknown as { hasNoMatchingConditions: boolean }).hasNoMatchingConditions;
  };
  expect(await onCount(1)).toBe(false);
  expect(await onCount(0)).toBe(true);
});
