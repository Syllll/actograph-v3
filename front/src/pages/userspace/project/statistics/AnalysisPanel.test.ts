/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { nextTick, shallowRef } from 'vue';
import type { ProjectCategory } from '@actograph/core';
import AnalysisPanel from './AnalysisPanel.vue';

const category = (key: string): ProjectCategory => ({
  key,
  name: key,
  kind: 'continuous',
  category: null,
  sources: [],
  ids: [1],
  codes: [
    {
      key: 'o' + key,
      name: key,
      kind: 'continuous',
      category: key,
      sources: [],
      ids: [1],
    },
  ],
});
const target = category('posture');
const mockView = shallowRef({
  protocol: { categories: [target, category('alarme')] },
  groups: [],
});
jest.mock('src/composables/use-projects/data', () => ({
  get view() {
    return mockView;
  },
  useProjectData: () => ({}),
}));
jest.mock('src/composables/use-projects/format', () => ({
  useProjectFormat: () => ({}),
}));
jest.mock('../GroupBars.vue', () => ({ render: () => null }));

it('updates the condition when another category changes while advanced statistics are open', async () => {
  const wrapper = mount(AnalysisPanel, {
    props: { cat: target, tab: 'advanced' },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { StatCard: { template: '<div><slot /></div>' }, QSelect: true },
    },
  });
  try {
    expect(wrapper.get('q-select-stub').attributes('modelvalue')).toBe(
      'oalarme'
    );
    mockView.value = { protocol: { categories: [target] }, groups: [] };
    await nextTick();
    expect(wrapper.find('q-select-stub').exists()).toBe(false);
    mockView.value = {
      protocol: { categories: [target, category('activité')] },
      groups: [],
    };
    await nextTick();
    expect(wrapper.get('q-select-stub').attributes('modelvalue')).toBe(
      'oactivité'
    );
  } finally {
    wrapper.unmount();
  }
});

it('chooses nothing in the place of the user when several observables could be followed', async () => {
  const two = {
    ...target,
    codes: ['a', 'b'].map((key) => ({
      key,
      name: key,
      kind: 'continuous' as const,
      category: 'posture',
      sources: [],
      ids: [1],
    })),
  };
  mockView.value = {
    protocol: { categories: [two, category('alarme'), category('activité')] },
    groups: [],
  };
  const wrapper = mount(AnalysisPanel, {
    props: { cat: two, tab: 'advanced' },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { StatCard: { template: '<div><slot /></div>' }, QSelect: true },
    },
  });
  try {
    expect(
      wrapper.get('q-select-stub').attributes('modelvalue')
    ).toBeUndefined();
    expect(wrapper.text()).toContain('projects.chooseCondition');
  } finally {
    wrapper.unmount();
  }
});
