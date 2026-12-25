/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import fr from 'src/i18n/fr/mcp';
import en from 'src/i18n/en-US/mcp';
import { rememberMcpPreferences } from 'src/platform/mcp-preferences-return';
import { externalChangeRevision } from 'src/utils/observation-mutation-guard';
import McpPreferencesSection from 'src/pages/userspace/_components/mcp/McpPreferencesSection.vue';

const mockApi = {
  settings: jest.fn(),
  enable: jest.fn(),
  disable: jest.fn(),
  visit: jest.fn(),
  launch: jest.fn(),
  createDesktopKey: jest.fn(),
  interventions: jest.fn(),
  connections: jest.fn(),
  disconnect: jest.fn(),
  webAddress: () => 'https://app.test/api/mcp',
};
const mockSignInAgain = jest.fn();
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
jest.mock('src/composables/use-mcp-sign-in-again', () => ({ useMcpSignInAgain: () => mockSignInAgain }));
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
  mockApi.connections.mockResolvedValue([]);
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

describe('labels of what the AI did', () => {
  const item = (tool: string, kind: string) => ({
    id: 1, observationId: 7, observationName: 'Marche', door: 'web', clientName: 'x', tool, kind,
    summary: 'Added 3 readings', status: 'done', createdAt: 1, undoneAt: null, canUndo: false,
  });

  it.each([
    ['add_readings', 'modify', 'mcp.history.tools.add_readings'],
    ['undo', 'undo', 'mcp.history.kinds.undo'],
    ['tool_of_tomorrow', 'modify', 'mcp.history.kinds.modify'],
    ['constructor', 'delete', 'mcp.history.kinds.delete'],
  ])('%s (%s) reads as %s, with the stored summary below', async (tool, kind, label) => {
    mockApi.interventions.mockResolvedValue([item(tool, kind)]);
    await open(settings());
    const line = find('mcp-intervention').text();
    expect(line).toContain(label);
    expect(line.indexOf('Added 3 readings')).toBeGreaterThan(line.indexOf(label));
  });

  it('exist for the 15 tools, in both languages', () => {
    const tools = [
      'actograph_guide', 'list_chronicles', 'get_chronicle', 'get_readings', 'get_statistics',
      'render_graph', 'export_chronicle', 'history', 'create_chronicle', 'add_readings',
      'edit_readings', 'edit_protocol', 'edit_chronicle', 'delete_chronicles', 'undo',
    ];
    expect(Object.keys(fr.history.tools).sort()).toEqual([...tools].sort());
    expect(Object.keys(en.history.tools).sort()).toEqual([...tools].sort());
  });
});

describe('connected applications (web)', () => {
  const web = (values = {}) => settings({ enabled: true, door: 'web', desktop: undefined, ...values });
  const connection = (id: number, application = {}, values = {}) => ({
    id, createdAt: 1, lastUsedAt: null, expiresAt: 2, isNew: false, ...values,
    application: {
      name: 'Claude', origin: 'recognized', local: false, redirectHost: 'claude.ai',
      redirectUri: 'https://claude.ai/cb', ...application,
    },
  });
  const openWeb = async (view = web()) => {
    mockApi.visit.mockResolvedValue(view);
    await open(view);
  };

  it('is read only on the web, once opened and turned on', async () => {
    await open(settings({ enabled: true, desktop }));
    expect(find('mcp-connections').exists()).toBe(false);
    wrapper.unmount();
    await openWeb(web({ enabled: false }));
    expect(mockApi.connections).not.toHaveBeenCalled();
  });

  it('says how to connect when there is none', async () => {
    await openWeb();
    expect(find('mcp-no-connection').exists()).toBe(true);
    expect(find('mcp-address').text()).toBe('https://app.test/api/mcp');
  });

  it('tells apart recognised, unknown and new applications', async () => {
    mockApi.connections.mockResolvedValue([
      connection(1),
      connection(2, { name: 'Zed', origin: 'dynamic-registration', local: true, redirectHost: '127.0.0.1' }, { isNew: true }),
      connection(3, { name: null, origin: 'metadata-document', redirectHost: 'x.test' }, { lastUsedAt: 5 }),
    ]);
    await openWeb();
    const [known, local, nameless] = wrapper.findAll('[data-testid="mcp-connection"]').map((item) => item.text());
    expect(known).toContain('claude.ai');
    expect(known).toContain('mcp.connections.recognized');
    expect(known).not.toContain('mcp.connections.new');
    expect(local).toContain('mcp.connections.local');
    expect(local).toContain('mcp.connections.unrecognized');
    expect(local).toContain('mcp.connections.new');
    expect(nameless).toContain('x.test');
    expect(nameless).not.toContain('mcp.connections.claims');
    expect(nameless).toContain('mcp.connections.lastUsedAt');
  });

  it.each([
    ['cut', undefined, 0],
    ['already gone', { response: { status: 404 } }, 0],
    ['not cut', { response: { status: 500 } }, 1],
  ])('asks, then shows the access as %s', async (_, error, left) => {
    mockApi.connections.mockResolvedValue([connection(4)]);
    await openWeb();
    await find('mcp-cut').trigger('click');
    expect(mockApi.disconnect).not.toHaveBeenCalled();
    if (error) mockApi.disconnect.mockRejectedValue(error);
    accept();
    await flushPromises();
    expect(mockApi.disconnect).toHaveBeenCalledWith(4);
    expect(wrapper.findAll('[data-testid="mcp-connection"]')).toHaveLength(left);
  });

  it.each([
    ['coming back from the consent tab', () => { document.dispatchEvent(new Event('visibilitychange')); }],
    ['the assistant has worked', () => { externalChangeRevision.value += 1; }],
  ])('shows a new connection when %s', async (_, happen) => {
    await openWeb();
    mockApi.connections.mockResolvedValue([connection(4)]);
    happen();
    await flushPromises();
    expect(wrapper.findAll('[data-testid="mcp-connection"]')).toHaveLength(1);
  });

  it('never shows a cut access again from a list asked for before the cut', async () => {
    mockApi.connections.mockResolvedValue([connection(4)]);
    await openWeb();
    let answer: (items: object[]) => void = () => undefined;
    mockApi.connections.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    document.dispatchEvent(new Event('visibilitychange'));
    await find('mcp-cut').trigger('click');
    accept();
    await flushPromises();
    answer([connection(4)]);
    await flushPromises();
    expect(find('mcp-no-connection').exists()).toBe(true);
  });

  it('can be read again after a failure', async () => {
    mockApi.connections.mockRejectedValueOnce(new Error('network'));
    await openWeb();
    expect(find('mcp-no-connection').exists()).toBe(false);
    await find('mcp-connections').find('[role="alert"] button').trigger('click');
    await flushPromises();
    expect(find('mcp-no-connection').exists()).toBe(true);
  });

  it('asks to sign in again when the sign-in is too old to turn the feature on', async () => {
    await openWeb(web({ enabled: false }));
    mockApi.enable.mockRejectedValue({ response: { status: 403, data: { code: 'MCP_LOGIN_TOO_OLD' } } });
    await find('mcp-switch').trigger('click');
    accept();
    await flushPromises();
    expect(mockNotify).not.toHaveBeenCalled();
    expect(mockDialogs[1].options.title).toBe('mcp.signInAgain.title');
    expect(mockSignInAgain).not.toHaveBeenCalled();
    accept();
    expect(mockSignInAgain).toHaveBeenCalledWith(rememberMcpPreferences);
    expect(find('mcp-switch').attributes('aria-checked')).toBe('false');
  });

  it('opens by itself when coming back from that sign-in', async () => {
    mockApi.settings.mockResolvedValue(web());
    mockApi.visit.mockResolvedValue(web());
    wrapper = mount(McpPreferencesSection, {
      props: { initiallyOpen: true }, global: { stubs, mocks: { $t: (key: string) => key } },
    });
    await flushPromises();
    expect(mockApi.connections).toHaveBeenCalledTimes(1);
  });
});

it('says everything in both languages', () => {
  const keys = (value: object, path = ''): string[] => Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'string' ? [`${path}${key}`] : keys(child, `${path}${key}.`));
  expect(keys(en)).toEqual(keys(fr));
});
