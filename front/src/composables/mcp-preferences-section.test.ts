/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import fr from 'src/i18n/fr/mcp';
import en from 'src/i18n/en-US/mcp';
import McpPreferencesSection from 'src/pages/userspace/_components/mcp/McpPreferencesSection.vue';

const mockApi = {
  settings: jest.fn(),
  enable: jest.fn(),
  disable: jest.fn(),
  visit: jest.fn(),
  launch: jest.fn(),
  createDesktopKey: jest.fn(),
  interventions: jest.fn(),
};
const mockNotify = jest.fn();
const mockSetEnabled = jest.fn();
const mockUndo = jest.fn();
/** Boîtes de dialogue demandées ; `accept()` clique sur OK dans la dernière. */
const mockDialogs: { options: any; ok?: () => void }[] = [];
const accept = () => mockDialogs[mockDialogs.length - 1].ok?.();

jest.mock('@services/mcp/index.service', () => ({ get mcpService() { return mockApi; } }));
jest.mock('src/composables/use-mcp-activity', () => ({
  useMcpActivity: () => ({ setEnabled: mockSetEnabled, undo: mockUndo }),
}));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: ref('fr') }) }));
jest.mock('@lib-improba/components', () => ({ DDialogCard: defineComponent({ render: () => h('div') }) }));
jest.mock('quasar', () => ({
  useDialogPluginComponent: Object.assign(() => ({}), { emits: ['ok', 'hide'] }),
  copyToClipboard: jest.fn().mockResolvedValue(undefined),
  useQuasar: () => ({
    notify: mockNotify,
    dialog: (options: any) => {
      const dialog: { options: any; ok?: () => void } = { options };
      mockDialogs.push(dialog);
      const chain = {
        onOk: (handler: () => void) => { dialog.ok = handler; return chain; },
        onCancel: () => chain,
      };
      return chain;
    },
  }),
}));

const button = defineComponent({
  props: { label: String, disable: Boolean, loading: Boolean },
  setup: (props) => () => h('button', { disabled: props.disable || props.loading }, props.label),
});
const slot = defineComponent({ setup: (_, { slots }) => () => h('div', slots.default?.()) });
const stubs = {
  QSeparator: true, QIcon: true, QSelect: true,
  QBtn: button, QList: slot, QItem: slot, QItemSection: slot, QItemLabel: slot,
  QToggle: defineComponent({
    props: { modelValue: Boolean },
    emits: ['update:modelValue'],
    setup: (props, { emit }) => () => h('button', {
      'aria-checked': props.modelValue, onClick: () => emit('update:modelValue', !props.modelValue),
    }),
  }),
  QExpansionItem: defineComponent({
    props: { label: String },
    emits: ['before-show'],
    setup: (props, { slots, emit }) => () => h('div', [
      h('button', { class: 'open', onClick: () => emit('before-show') }, props.label), slots.default?.(),
    ]),
  }),
};

const desktop = { listening: true, port: 1, endpointFile: '/data/mcp-endpoint.json', key: null };
const settings = (values = {}) => ({
  enabled: false, entitled: true, entitlementReason: 'professional', door: 'desktop', enabledAt: null,
  desktop: { ...desktop, listening: false }, ...values,
});
let wrapper: VueWrapper;
const find = (id: string) => wrapper.find(`[data-testid="${id}"]`);
const open = async (view: object) => {
  mockApi.settings.mockResolvedValue(view);
  wrapper = mount(McpPreferencesSection, { global: { stubs, mocks: { $t: (key: string) => key } } });
  await flushPromises();
  await wrapper.find('.open').trigger('click');
  await flushPromises();
};

beforeEach(() => {
  jest.resetAllMocks();
  mockDialogs.length = 0;
  mockApi.interventions.mockResolvedValue([]);
  mockApi.launch.mockResolvedValue({ command: '/app', bridgePath: '/data/mcp/bridge.cjs', platform: 'linux' });
});
afterEach(() => wrapper?.unmount());

it.each([404, 403])('is not rendered when the server answers %i', async (status) => {
  mockApi.settings.mockRejectedValue({ response: { status } });
  wrapper = mount(McpPreferencesSection, { global: { stubs, mocks: { $t: (key: string) => key } } });
  expect(find('mcp-section').exists()).toBe(false);
  await flushPromises();
  expect(find('mcp-section').exists()).toBe(false);
});

it('reads nothing more than the settings while collapsed', async () => {
  mockApi.settings.mockResolvedValue(settings({ door: 'web', desktop: undefined }));
  wrapper = mount(McpPreferencesSection, { global: { stubs, mocks: { $t: (key: string) => key } } });
  await flushPromises();
  expect(find('mcp-section').exists()).toBe(true);
  expect(mockApi.interventions).not.toHaveBeenCalled();
  expect(mockApi.visit).not.toHaveBeenCalled();
});

it('explains the licence, without a switch', async () => {
  await open(settings({ entitled: false, entitlementReason: 'not-professional' }));
  expect(find('mcp-not-entitled').text()).toBe('mcp.notEntitled');
  expect(find('mcp-switch').exists()).toBe(false);
  expect(find('mcp-turn-off').exists()).toBe(false);
});

it('still lets a lapsed licence turn the access off', async () => {
  await open(settings({ enabled: true, entitled: false, entitlementReason: 'not-professional' }));
  await find('mcp-turn-off').trigger('click');
  mockApi.disable.mockResolvedValue(settings({ entitled: false }));
  accept();
  await flushPromises();
  expect(mockApi.disable).toHaveBeenCalled();
});

it('turns on only after the warning is accepted, and off after one question', async () => {
  await open(settings());
  expect(find('mcp-status').exists()).toBe(false);
  await find('mcp-switch').trigger('click');
  expect(mockApi.enable).not.toHaveBeenCalled();
  expect(find('mcp-switch').attributes('aria-checked')).toBe('false');
  mockApi.enable.mockResolvedValue(settings({ enabled: true, desktop }));
  accept();
  await flushPromises();
  expect(mockSetEnabled).toHaveBeenLastCalledWith(true);
  expect(find('mcp-status').text()).toContain('mcp.desktop.listening');

  await find('mcp-switch').trigger('click');
  expect(mockApi.disable).not.toHaveBeenCalled();
  expect(mockDialogs[1].options.message).toBe('mcp.disable.messageDesktop');
  mockApi.disable.mockResolvedValue(settings());
  accept();
  await flushPromises();
  expect(mockSetEnabled).toHaveBeenLastCalledWith(false);
  expect(find('mcp-status').exists()).toBe(false);
});

it('shows why the access did not start', async () => {
  await open(settings({ enabled: true, desktop: { ...desktop, listening: false, error: 'listen-failed' } }));
  expect(find('mcp-status').text()).toContain('mcp.desktop.errors.listen-failed');
});

it('shows a new key once and puts it in the configuration', async () => {
  await open(settings({ enabled: true, desktop }));
  expect(find('mcp-config').exists()).toBe(false);
  mockApi.createDesktopKey.mockResolvedValue({ key: 'agk_new', endpointFile: desktop.endpointFile });
  const withKey = settings({ enabled: true, desktop: { ...desktop, key: { createdAt: 1, lastUsedAt: null } } });
  mockApi.settings.mockResolvedValue(withKey);
  await find('mcp-create-key').trigger('click');
  await flushPromises();
  expect(mockDialogs).toHaveLength(0);
  expect(find('mcp-key').text()).toContain('agk_new');
  expect(find('mcp-config').text()).toContain('agk_new');
  wrapper.unmount();

  await open(withKey);
  expect(find('mcp-key').exists()).toBe(false);
  expect(find('mcp-config').text()).toContain('mcp.desktop.keyPlaceholder');
  mockApi.createDesktopKey.mockClear();
  await find('mcp-create-key').trigger('click');
  expect(mockDialogs[0].options.message).toBe('mcp.desktop.newKeyMessage');
  expect(mockApi.createDesktopKey).not.toHaveBeenCalled();
});

describe('what the AI did', () => {
  const item = (id: number, values = {}) => ({
    id, observationId: 7, observationName: 'Marche', door: 'web', clientName: 'Claude', tool: 't',
    kind: 'modify', summary: `Change ${id}`, status: 'done', createdAt: 1, undoneAt: null, canUndo: false, ...values,
  });

  it('lists changes on the web, and offers undo only where possible', async () => {
    mockApi.visit.mockResolvedValue(settings({ enabled: true, door: 'web', desktop: undefined }));
    mockApi.interventions.mockResolvedValue([item(2, { canUndo: true }), item(1)]);
    await open(settings({ door: 'web', desktop: undefined }));
    expect(find('mcp-status').exists()).toBe(false);
    expect(wrapper.findAll('[data-testid="mcp-intervention"]')).toHaveLength(2);
    expect(wrapper.findAll('[data-testid="mcp-undo"]')).toHaveLength(1);
    mockUndo.mockResolvedValue({ overwroteManualWork: true });
    await find('mcp-undo').trigger('click');
    await flushPromises();
    expect(mockUndo).toHaveBeenCalledWith(2, false);
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'mcp.history.undoneManual' }));
  });

  it('asks before undoing later changes too', async () => {
    mockApi.interventions.mockResolvedValue([item(2, { canUndo: true })]);
    await open(settings());
    mockUndo.mockRejectedValueOnce({ response: { data: { code: 'LATER_INTERVENTIONS' } } });
    await find('mcp-undo').trigger('click');
    await flushPromises();
    expect(mockNotify).not.toHaveBeenCalled();
    mockUndo.mockResolvedValue({ overwroteManualWork: false });
    accept();
    await flushPromises();
    expect(mockUndo).toHaveBeenLastCalledWith(2, true);
  });
});

it('says everything in both languages', () => {
  const keys = (value: object, path = ''): string[] => Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'string' ? [`${path}${key}`] : keys(child, `${path}${key}.`));
  expect(keys(en)).toEqual(keys(fr));
});
