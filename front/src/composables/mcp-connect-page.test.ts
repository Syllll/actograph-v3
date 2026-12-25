/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import McpConnect from 'src/pages/connect/Index.vue';
import { connectRequest, setConnectRequest } from 'src/platform/web-connect';

const mockApi = { describeRequest: jest.fn(), decideRequest: jest.fn() };
const mockLogout = jest.fn();
const mockPush = jest.fn();
jest.mock('@services/mcp/index.service', () => ({ get mcpService() { return mockApi; } }));
jest.mock('@lib-improba/composables/use-auth', () => ({ useAuth: () => ({ methods: { logout: mockLogout } }) }));
jest.mock('vue-router', () => ({ useRouter: () => ({ push: mockPush }) }));
const mockT = (key: string, values?: object) => `${key}${values ? JSON.stringify(values) : ''}`;
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: mockT }) }));

const MINUTE = 60_000;
const claude = {
  name: 'Claude', origin: 'recognized', local: false, redirectHost: 'claude.ai',
  redirectUri: 'https://claude.ai/api/mcp/auth_callback',
};
const describe_ = (application = {}, values = {}) => ({
  application: { ...claude, ...application }, account: { username: 'zoe@example.test' },
  expiresAt: 0, remainingMs: 5 * MINUTE - 1000, blocker: null, ...values,
});
const refusal = (code: string) => ({ response: { status: 403, data: { code } } });
const slot = defineComponent({ setup: (_, { slots }) => () => h('div', slots.default?.()) });
const button = defineComponent({
  props: { label: String, disable: Boolean, loading: Boolean },
  setup: (props) => () => h('button', { disabled: props.disable }, props.label),
});
const assign = jest.fn();
let wrapper: VueWrapper;
const find = (id: string) => wrapper.find(`[data-testid="connect-${id}"]`);
const open = async () => {
  wrapper = mount(McpConnect, {
    global: { stubs: { DPage: slot, DCard: slot, QBtn: button, QIcon: true, QSpinner: true }, mocks: { $t: mockT } },
  });
  await flushPromises();
};

const realLocation = window.location;
beforeAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: { assign } });
});
afterAll(() => Object.defineProperty(window, 'location', { configurable: true, value: realLocation }));
beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  mockApi.describeRequest.mockResolvedValue(describe_());
  setConnectRequest('SEALED');
});
afterEach(() => {
  wrapper.unmount();
  jest.useRealTimers();
});

it('shows where the access goes first, then who asks and for which account', async () => {
  await open();
  expect(mockApi.describeRequest).toHaveBeenCalledWith('SEALED');
  expect(find('destination').text()).toBe('claude.ai');
  expect(find('uri').text()).toBe(claude.redirectUri);
  expect(find('identity').text()).toContain('mcp.connect.recognized');
  expect(find('unrecognized').exists()).toBe(false);
  expect(find('account').text()).toBe('zoe@example.test');
  expect(wrapper.text()).toContain('mcp.connect.onlyIf');
  const text = wrapper.text();
  expect(text.indexOf('claude.ai')).toBeLessThan(text.indexOf('mcp.connect.recognized'));
  // Tout l'avertissement est là : la fonction est allumée d'avance sur le web.
  for (const line of ['access', 'sharing', 'confirmations', 'undo', 'cut']) {
    expect(text).toContain(`mcp.connect.meaning.${line}`);
  }
  expect(find('student').exists()).toBe(false);
  // Rien n'est approuvé ni sélectionné d'avance.
  expect(mockApi.decideRequest).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(document.body);
});

it('tells a student what the application will not lift', async () => {
  mockApi.describeRequest.mockResolvedValue(describe_({}, { access: 'student' }));
  await open();
  expect(find('student').text()).toBe('mcp.studentNotice');
});

it.each(['metadata-document', 'dynamic-registration', 'something-new'])(
  'warns about an application known only by its own word (%s)', async (origin) => {
    mockApi.describeRequest.mockResolvedValue(describe_({ origin, name: 'Zed', local: true, redirectHost: '127.0.0.1' }));
    await open();
    expect(find('destination').text()).toBe('mcp.connect.local');
    expect(find('identity').text()).toContain('mcp.connect.claims{"name":"Zed"}');
    expect(find('unrecognized').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('mcp.connect.recognized');
  },
);

it('never vouches for a local application, whatever the server says', async () => {
  mockApi.describeRequest.mockResolvedValue(describe_({
    name: 'Claude Code', local: true, redirectHost: 'localhost:31337', redirectUri: 'http://localhost:31337/callback',
  }));
  await open();
  expect(wrapper.text()).not.toContain('mcp.connect.recognized');
  expect(find('identity').text()).toContain('mcp.connect.claims{"name":"Claude Code"}');
  expect(find('unrecognized').exists()).toBe(true);
});

it('puts forward the domain that really receives the access', async () => {
  const redirectUri = 'https://claude.ai.evil.example/cb';
  mockApi.describeRequest.mockResolvedValue(describe_({ origin: 'dynamic-registration', redirectHost: 'claude.ai.evil.example', redirectUri }));
  await open();
  expect(find('destination').find('strong').text()).toBe('evil.example');
  expect(find('destination').text()).toBe('claude.ai.evil.example');
  expect(find('uri').text()).toBe(redirectUri);
  expect(wrapper.find('[data-testid="redirect-international"]').exists()).toBe(false);
});

it('says that an address is internationalised', async () => {
  mockApi.describeRequest.mockResolvedValue(describe_({ origin: 'dynamic-registration', redirectHost: 'xn--clade-5va.ai' }));
  await open();
  expect(find('destination').text()).toContain('xn--clade-5va.ai');
  expect(find('destination').text()).toContain('mcp.connect.international');
});

it('says nothing of a name the server withheld', async () => {
  mockApi.describeRequest.mockResolvedValue(describe_({ origin: 'dynamic-registration', name: null }));
  await open();
  expect(wrapper.text()).not.toContain('mcp.connect.claims');
  expect(find('unrecognized').exists()).toBe(true);
});

describe('blockers', () => {
  const texts = { disabled: 'mcp.connect.disabled', 'not-entitled': 'mcp.notEntitled', 'login-too-old': 'mcp.connect.loginTooOld' };
  it.each([
    ['disabled', 'MCP_DISABLED', true],
    ['not-entitled', 'MCP_NOT_ENTITLED', true],
    ['login-too-old', 'MCP_LOGIN_TOO_OLD', false],
  ] as const)('%s: from the description, from its refusal, and from the approval', async (blocker, code, openApp) => {
    const check = () => {
      expect(find('blocker').text()).toContain(texts[blocker]);
      expect(find('approve').exists()).toBe(false);
      expect(find('deny').exists()).toBe(false);
      expect(find('open-app').exists()).toBe(openApp);
      wrapper.unmount();
    };
    mockApi.describeRequest.mockResolvedValue(describe_({}, { blocker }));
    await open();
    check();

    setConnectRequest('SEALED');
    mockApi.describeRequest.mockRejectedValue(refusal(code));
    await open();
    check();

    setConnectRequest('SEALED');
    mockApi.describeRequest.mockResolvedValue(describe_());
    mockApi.decideRequest.mockRejectedValue(refusal(code));
    await open();
    await find('approve').trigger('click');
    await flushPromises();
    expect(assign).not.toHaveBeenCalled();
    check();
  });

  it('signs out once and keeps the request for the next sign-in', async () => {
    mockApi.describeRequest.mockResolvedValue(describe_({}, { blocker: 'login-too-old' }));
    await open();
    await find('sign-in-again').trigger('click');
    await find('sign-in-again').trigger('click');
    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('actograph_connect_request')).toBe('SEALED');
  });

  it('changes account the same way', async () => {
    await open();
    await find('switch').trigger('click');
    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(connectRequest.value).toBe('SEALED');
    expect(find('approve').attributes('disabled')).toBeDefined();
  });
});

describe('a request that is no longer valid', () => {
  const expectInvalid = () => {
    expect(find('invalid').exists()).toBe(true);
    expect(find('approve').exists()).toBe(false);
    expect(find('open-app').exists()).toBe(true);
    expect(connectRequest.value).toBeNull();
  };

  it('is said without calling the server when there is none', async () => {
    setConnectRequest(null);
    await open();
    expectInvalid();
    expect(mockApi.describeRequest).not.toHaveBeenCalled();
    await find('open-app').trigger('click');
    expect(mockPush).toHaveBeenCalledWith({ name: 'user_home' });
  });

  it('is said when the server refuses it, at once or on approval', async () => {
    mockApi.describeRequest.mockRejectedValueOnce(refusal('MCP_REQUEST_INVALID'));
    await open();
    expectInvalid();
    wrapper.unmount();

    setConnectRequest('SEALED');
    mockApi.decideRequest.mockRejectedValue(refusal('MCP_REQUEST_INVALID'));
    await open();
    await find('approve').trigger('click');
    await flushPromises();
    expectInvalid();
  });

  it('counts down, then removes the buttons', async () => {
    await open();
    expect(find('validity').text()).toBe('mcp.connect.validMinutes{"count":4}');
    await jest.advanceTimersByTimeAsync(3 * MINUTE);
    expect(find('validity').text()).toBe('mcp.connect.validMinutes{"count":1}');
    await jest.advanceTimersByTimeAsync(MINUTE);
    expect(find('validity').text()).toBe('mcp.connect.validSoon');
    await jest.advanceTimersByTimeAsync(MINUTE);
    expectInvalid();
  });
});

it('can be read again after a network failure', async () => {
  mockApi.describeRequest.mockRejectedValueOnce(new Error('network'));
  await open();
  expect(wrapper.find('[role="alert"]').text()).toBe('mcp.connect.loadFailed');
  await wrapper.find('button').trigger('click');
  await flushPromises();
  expect(find('approve').exists()).toBe(true);
});

describe('answering', () => {
  it.each([['approve', 'approved'], ['deny', 'denied']] as const)(
    '%s: once, then back to the application', async (decision, phase) => {
      await open();
      let answer!: (value: object) => void;
      mockApi.decideRequest.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
      void find(decision).trigger('click');
      void find(decision).trigger('click');
      void find(decision === 'approve' ? 'deny' : 'approve').trigger('click');
      await flushPromises();
      expect(mockApi.decideRequest).toHaveBeenCalledTimes(1);
      expect(mockApi.decideRequest).toHaveBeenCalledWith(decision, 'SEALED');
      assign.mockImplementation(() => expect(connectRequest.value).toBeNull());
      answer({ redirectTo: 'http://127.0.0.1:4242/callback?code=c&state=s' });
      await flushPromises();
      expect(assign).toHaveBeenCalledWith('http://127.0.0.1:4242/callback?code=c&state=s');
      expect(find('done').text()).toBe(`mcp.connect.${phase}`);
      expect(wrapper.text()).toContain('mcp.connect.goBack');
      await jest.advanceTimersByTimeAsync(10 * MINUTE);
      expect(find('done').exists()).toBe(true);
    },
  );

  it.each(['javascript:alert(1)', 'data:text/html,x', '/relative', undefined])('never opens %p', async (redirectTo) => {
    mockApi.decideRequest.mockResolvedValue({ redirectTo });
    await open();
    await find('approve').trigger('click');
    await flushPromises();
    expect(assign).not.toHaveBeenCalled();
    expect(find('invalid').exists()).toBe(true);
  });

  it('allows another try after a network failure', async () => {
    mockApi.decideRequest.mockRejectedValueOnce(new Error('network'));
    await open();
    await find('approve').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('mcp.connect.decisionFailed');
    expect(find('approve').attributes('disabled')).toBeUndefined();
  });

  it('answers only the request on screen, even if another one arrives', async () => {
    await open();
    let describeSecond!: (value: object) => void;
    mockApi.describeRequest.mockReturnValue(new Promise((resolve) => { describeSecond = resolve; }));
    setConnectRequest('SECOND');
    await flushPromises();
    expect(find('approve').exists()).toBe(false);
    describeSecond(describe_({ redirectHost: 'other.test' }));
    await flushPromises();
    expect(find('destination').text()).toBe('other.test');
    mockApi.decideRequest.mockResolvedValue({ redirectTo: 'https://other.test/' });
    await find('approve').trigger('click');
    expect(mockApi.decideRequest).toHaveBeenCalledWith('approve', 'SECOND');
  });
});

it('drops the request when the user leaves the page', async () => {
  await open();
  wrapper.unmount();
  expect(connectRequest.value).toBeNull();
  expect(sessionStorage.length).toBe(0);
});
