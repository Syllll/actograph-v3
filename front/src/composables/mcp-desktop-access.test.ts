/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import fr from 'src/i18n/fr/mcp';
import en from 'src/i18n/en-US/mcp';
import McpDesktopAccess from 'src/pages/userspace/_components/mcp/McpDesktopAccess.vue';

const mockApi = { launch: jest.fn(), createDesktopKey: jest.fn() };
const mockCopy = jest.fn();
const mockDialogs: (() => void)[] = [];

jest.mock('@services/mcp/index.service', () => ({ get mcpService() { return mockApi; } }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: ref('fr') }) }));
jest.mock('quasar', () => ({
  copyToClipboard: (text: string) => { mockCopy(text); return Promise.resolve(); },
  useQuasar: () => ({
    notify: jest.fn(),
    dialog: () => ({ onOk: (handler: () => void) => { mockDialogs.push(handler); } }),
  }),
}));

const stubs = {
  QIcon: true,
  QBtn: defineComponent({
    props: { label: String },
    setup: (props) => () => h('button', props.label),
  }),
  QSelect: defineComponent({
    inheritAttrs: false,
    emits: ['update:modelValue'],
    setup: (_, { emit }) => () => h('select', {
      onChange: (event: Event) => emit('update:modelValue', (event.target as HTMLInputElement).title),
    }),
  }),
};
let wrapper: VueWrapper;
const all = (id: string) => wrapper.findAll(`[data-testid="${id}"]`);
const access = {
  listening: true, port: 1, endpointFile: '/data/mcp-endpoint.json', key: { createdAt: 1, lastUsedAt: null },
};
const open = async (launch: object = {}, key: typeof access.key | null = access.key) => {
  mockApi.launch.mockResolvedValue({
    command: '/app', bridgePath: '/data/mcp/bridge.cjs', platform: 'linux', ...launch,
  });
  wrapper = mount(McpDesktopAccess, {
    props: { access: { ...access, key } }, global: { stubs, mocks: { $t: (key: string) => key } },
  });
  await flushPromises();
};
const choose = async (client: string) => {
  const select = wrapper.find('select');
  select.element.title = client;
  await select.trigger('change');
};

beforeEach(() => {
  mockCopy.mockClear();
  mockApi.launch.mockClear();
  mockDialogs.length = 0;
  mockApi.createDesktopKey.mockReset().mockResolvedValue({ key: 'agk_new' });
});
afterEach(() => wrapper?.unmount());

it.each(['claude-desktop', 'claude-code', 'cursor', 'vscode'])(
  'never lets an incomplete block be copied: a new key completes it (%s)',
  async (client) => {
    await open();
    await choose(client);
    expect(all('mcp-incomplete')).toHaveLength(1);
    expect(all('mcp-copy-config')).toHaveLength(0);

    await all('mcp-new-key-for-config')[0].trigger('click');
    expect(mockApi.createDesktopKey).not.toHaveBeenCalled();
    mockDialogs[0]();
    await flushPromises();
    expect(all('mcp-incomplete')).toHaveLength(0);
    await all('mcp-copy-config')[0].trigger('click');
    expect(mockCopy.mock.calls[0][0]).toContain('agk_new');
    expect(mockCopy.mock.calls[0][0]).not.toContain('keyPlaceholder');
  },
);

it('offers every raw value but the missing key', async () => {
  await open();
  await choose('other');
  const copied = async () => {
    mockCopy.mockClear();
    for (const button of wrapper.findAll('[data-testid="mcp-fields"] button')) await button.trigger('click');
    return mockCopy.mock.calls.flat();
  };
  expect(await copied()).toEqual(['/app', '/data/mcp/bridge.cjs', '1', access.endpointFile]);
  await all('mcp-new-key-for-config')[0].trigger('click');
  mockDialogs[0]();
  await flushPromises();
  expect(await copied()).toContain('agk_new');
});

it('prepares the local bridge only once a key exists', async () => {
  await open({}, null);
  expect(mockApi.launch).not.toHaveBeenCalled();
  await all('mcp-create-key')[0].trigger('click');
  await flushPromises();
  expect(mockApi.launch).toHaveBeenCalledTimes(1);
  expect(all('mcp-copy-config')).toHaveLength(1);
});

it('lets Windows users migrate only the JSON command without rotating their key', async () => {
  const command = 'C:\\Users\\Zoé Test\\mcp\\actograph-mcp-node.exe';
  await open({ platform: 'win32', standalone: true, command });
  await all('mcp-copy-command')[0].trigger('click');
  expect(mockCopy).toHaveBeenLastCalledWith(JSON.stringify(command));
  expect(mockApi.createDesktopKey).not.toHaveBeenCalled();
  expect(all('mcp-copy-config')).toHaveLength(0);
  expect(all('mcp-config')[0].text()).not.toContain('ELECTRON_RUN_AS_NODE');
  await choose('claude-code');
  expect(all('mcp-copy-command')).toHaveLength(0);
  expect(all('mcp-config')[0].text()).not.toContain('ELECTRON_RUN_AS_NODE');
  await choose('cursor');
  await all('mcp-new-key-for-config')[0].trigger('click');
  mockDialogs[0]();
  await flushPromises();
  expect(all('mcp-copy-command')).toHaveLength(0);
  const server = JSON.parse(all('mcp-config')[0].text()).mcpServers['actograph-bureau'];
  expect(server).toEqual({
    command, args: ['/data/mcp/bridge.cjs'],
    env: { ACTOGRAPH_MCP_KEY: 'agk_new', ACTOGRAPH_MCP_ENDPOINT_FILE: access.endpointFile },
  });
});

it('names both terminals on Windows, none elsewhere', async () => {
  await open({ platform: 'win32' });
  await choose('claude-code');
  expect(all('mcp-config')).toHaveLength(2);
  expect(wrapper.text()).toContain('mcp.desktop.shells.powershell');
  expect(wrapper.text()).toContain('mcp.desktop.shells.cmd');
  wrapper.unmount();
  await open();
  await choose('claude-code');
  expect(all('mcp-config')).toHaveLength(1);
  expect(wrapper.text()).not.toContain('mcp.desktop.shells');
});

it('asks to move a translocated application before giving any block', async () => {
  await open({ platform: 'darwin', issue: 'translocated' });
  expect(all('mcp-move-first')).toHaveLength(1);
  expect(all('mcp-config')).toHaveLength(0);
  expect(wrapper.find('select').exists()).toBe(false);
});

it.each([
  [{ platform: 'darwin' }, { moved: 1, issue: 0 }],
  [{ platform: 'win32' }, { moved: 0, issue: 0 }],
  [{ platform: 'linux', issue: 'extracted' }, { moved: 0, issue: 1 }],
])('says what is particular to this computer (%p)', async (launch, expected) => {
  await open(launch);
  expect({ moved: all('mcp-moved').length, issue: all('mcp-launch-issue').length }).toEqual(expected);
});

it.each([['fr', fr], ['en', en]])('names only applications that reach this computer (%s)', (_, { desktop }) => {
  expect(JSON.stringify(desktop)).not.toMatch(/ChatGPT|Mistral/);
  expect(desktop.anyClient).toContain('Claude Desktop, Claude Code, Cursor, VS Code');
});
