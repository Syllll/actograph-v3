/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { shallowRef } from 'vue';
import CompareBy from './CompareBy.vue';

const mockProject = shallowRef<Record<string, unknown>>({});
const save = jest.fn();
jest.mock('src/composables/use-projects/data', () => ({
  get project() {
    return mockProject;
  },
  useProjectData: () => ({ save, busy: { value: false } }),
}));
jest.mock('src/composables/use-projects', () => ({
  editor: { value: undefined },
}));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const pick = (value: string | null) => {
  const wrapper = mount(CompareBy, {
    global: {
      mocks: {
        $t: (key: string) => key,
        $q: { screen: { lt: { md: false } } },
      },
      stubs: { QSelect: true, QBtn: true, QTooltip: true },
    },
  });
  (wrapper.vm as unknown as { pick: (v: string | null) => void }).pick(value);
  wrapper.unmount();
};

beforeEach(() => {
  save.mockReset();
  mockProject.value = {
    id: 1,
    criteria: [{ id: 'avant', name: 'A' }],
    groupBy: 'avant',
  };
});

it('all together: the project keeps what the user wants to see without groups', () => {
  pick(null);
  expect(save).toHaveBeenLastCalledWith({ groupBy: null, ungrouped: 'none' });
  mockProject.value = {
    id: 1,
    criteria: [],
    groupBy: 'avant',
    ungrouped: 'duo',
  };
  pick(null);
  expect(save).toHaveBeenLastCalledWith({ groupBy: null, ungrouped: 'duo' });
});

it('another comparison only changes the comparison', () => {
  pick('avant');
  expect(save).toHaveBeenLastCalledWith({ groupBy: 'avant' });
});
