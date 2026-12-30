/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { nextTick, shallowRef } from 'vue';
import {
  projectAfter,
  projectConditions,
  projectInterruptions,
  type ProjectCategory,
} from '@actograph/core';
import ConditionsPanel from './ConditionsPanel.vue';
import TransitionsPanel from './TransitionsPanel.vue';

const category = (key: string, codes = ['o' + key]): ProjectCategory => ({
  key,
  name: key,
  kind: 'continuous',
  category: null,
  sources: [],
  ids: [1],
  codes: codes.map((code) => ({
    key: code,
    name: code,
    kind: 'continuous',
    category: key,
    sources: [],
    ids: [1],
  })),
});
const posture = category('posture', ['debout', 'assis', 'accroupi']);
const view = (...categories: ProjectCategory[]) => ({ protocol: { categories }, groups: [] });
const mockView = shallowRef(view(posture));
jest.mock('src/composables/use-projects/data', () => ({
  get view() {
    return mockView;
  },
}));
jest.mock('src/composables/use-projects/format', () => ({
  useProjectFormat: () => ({ fd: String, quotedList: String, quoted: String, label: String }),
}));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('../GroupBars.vue', () => ({ render: () => null }));
jest.mock('src/components/graph-tools/GraphSegmented.vue', () => ({
  name: 'GraphSegmented',
  props: ['modelValue', 'options'],
  emits: ['update:modelValue'],
  render: () => null,
}));
jest.mock('@actograph/core', () => ({
  projectConditions: jest.fn(),
  projectInterruptions: jest.fn(),
  projectAfter: jest.fn(),
  projectMean: jest.fn(),
}));
const conditions = projectConditions as jest.Mock;
const interruptions = projectInterruptions as jest.Mock;
const after = projectAfter as jest.Mock;

const QSelect = {
  name: 'QSelect',
  props: ['modelValue', 'options'],
  emits: ['update:modelValue'],
  template: '<div />',
};
const show = (panel: typeof ConditionsPanel | typeof TransitionsPanel, cat: ProjectCategory) =>
  mount(panel as typeof ConditionsPanel, {
    props: { cat },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        StatCard: { template: '<div><slot /></div>' },
        QSelect,
        QBtn: { emits: ['click'], template: '<button @click="$emit(\'click\')" />' },
        QTooltip: true,
      },
    },
  });
const selects = (w: ReturnType<typeof show>) => w.findAllComponents({ name: 'QSelect' });
const values = (w: ReturnType<typeof show>) => selects(w).map((s) => s.props('modelValue'));

beforeEach(() => {
  conditions.mockReset().mockReturnValue({ n: 0, spans: [], spanShares: [], lines: [] });
  interruptions.mockReset().mockReturnValue({ details: [], lost: 0, rate: [], back: [], longest: [] });
  after.mockReset().mockReturnValue([]);
});

describe('conditions', () => {
  it('chooses nothing for the user, even when a single observable is possible', () => {
    mockView.value = view(posture, category('alarme'));
    const w = show(ConditionsPanel, posture);
    expect(values(w)).toEqual([undefined]);
    expect(w.text()).toContain('projects.chooseCondition');
    expect(conditions).not.toHaveBeenCalled();
  });
  it('combines several conditions, each one on or off, never the same observable twice', async () => {
    mockView.value = view(posture, category('alarme'), category('regard', ['écran', 'route']));
    const w = show(ConditionsPanel, posture);
    await selects(w)[0].vm.$emit('update:modelValue', 'écran');
    await w.findAll('button')[w.findAll('button').length - 1].trigger('click');
    expect(selects(w)[1].props('options').map((o: { value: string }) => o.value)).toEqual(['oalarme', 'route']);
    await selects(w)[1].vm.$emit('update:modelValue', 'oalarme');
    const choices = w.findAllComponents({ name: 'GraphSegmented' });
    await choices[0].vm.$emit('update:modelValue', 'or');
    await choices[2].vm.$emit('update:modelValue', 'off');
    await nextTick();
    const [, key, asked, operator] = conditions.mock.lastCall!;
    expect([key, operator]).toEqual(['posture', 'or']);
    expect(asked).toMatchObject([
      { code: 'écran', on: true },
      { code: 'oalarme', on: false },
    ]);
  });
  it('keeps the conditions that still make sense when the category or the protocol changes', async () => {
    const regard = category('regard', ['écran', 'route']);
    mockView.value = view(posture, category('alarme'), regard);
    const w = show(ConditionsPanel, posture);
    await selects(w)[0].vm.$emit('update:modelValue', 'écran');
    mockView.value = view(posture, regard);
    await nextTick();
    expect(values(w)).toEqual(['écran']);
    await w.setProps({ cat: regard });
    expect(values(w)).toEqual([undefined]);
    mockView.value = view(regard);
    await nextTick();
    expect(w.text()).toContain('projects.condNone');
  });
});

describe('transitions', () => {
  it('asks for the initial state first', async () => {
    mockView.value = view(posture);
    const w = show(TransitionsPanel, posture);
    expect(values(w)).toEqual([[]]);
    expect(after).not.toHaveBeenCalled();
    await selects(w)[0].vm.$emit('update:modelValue', ['debout']);
    expect(after).toHaveBeenLastCalledWith(mockView.value, 'posture', ['debout']);
    expect(values(w)).toEqual([['debout'], '', 300000]);
    expect(interruptions).not.toHaveBeenCalled();
  });
  it('counts several initial states as one, and forgets a next state that became one of them', async () => {
    mockView.value = view(posture);
    const w = show(TransitionsPanel, posture);
    await selects(w)[0].vm.$emit('update:modelValue', ['debout']);
    await selects(w)[1].vm.$emit('update:modelValue', 'assis');
    await selects(w)[2].vm.$emit('update:modelValue', Infinity);
    expect(interruptions).toHaveBeenLastCalledWith(mockView.value, 'posture', 'assis', ['debout'], Infinity);
    await selects(w)[0].vm.$emit('update:modelValue', ['debout', 'assis']);
    // One answer is left.
    expect(values(w)[1]).toBe('accroupi');
    await selects(w)[0].vm.$emit('update:modelValue', []);
    await selects(w)[0].vm.$emit('update:modelValue', ['accroupi']);
    expect(values(w)[1]).toBe('');
  });
});
