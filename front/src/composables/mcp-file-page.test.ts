/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, reactive } from 'vue';
import McpFilePage from 'src/pages/ai-file/Index.vue';
import { pendingAiFile, rememberAiFile } from 'src/platform/web-ai-file';

const ID = 'AbCdEfGhIjKlMnOpQrStUv-_';
const PATH = `/ai-file/${ID}`;
const mockGet = jest.fn();
const mockSave = jest.fn();
const mockLogout = jest.fn();
const mockPush = jest.fn();
const mockRoute = reactive({ path: PATH });
const mockShared = { user: { fullname: 'Zoé Martin' } };
const mockT = (key: string, values?: object) => `${key}${values ? JSON.stringify(values) : ''}`;
jest.mock('src/../lib-improba/boot/axios', () => ({ api: () => ({ get: mockGet }) }));
jest.mock('@services/utils/http.utils', () => ({ __esModule: true, default: { apiUrl: () => '/api' } }));
jest.mock('src/utils/mcp-file', () => ({ ...jest.requireActual('src/utils/mcp-file'), saveMcpFile: (file: object) => mockSave(file) }));
jest.mock('@lib-improba/composables/use-auth', () => ({
  useAuth: () => ({ sharedState: mockShared, methods: { logout: mockLogout } }),
}));
jest.mock('vue-router', () => ({ useRoute: () => mockRoute, useRouter: () => ({ push: mockPush }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: mockT, locale: { value: 'fr' } }) }));

const slot = defineComponent({ setup: (_, { slots }) => () => h('div', slots.default?.()) });
const button = defineComponent({ props: { label: String }, setup: (props) => () => h('button', props.label) });
let wrapper: VueWrapper;
const find = (id: string) => wrapper.find(`[data-testid="ai-file-${id}"]`);
const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
const answer = (disposition?: string, bytes = 12_300) => ({
  data: new Blob([svg.padEnd(bytes)], { type: 'image/svg+xml' }),
  headers: { 'content-disposition': disposition },
});
const open = async () => {
  wrapper = mount(McpFilePage, {
    global: { stubs: { DPage: slot, DCard: slot, QBtn: button, QIcon: true, QSpinner: true }, mocks: { $t: mockT } },
  });
  await flushPromises();
};

beforeEach(() => {
  jest.resetAllMocks();
  sessionStorage.clear();
  mockRoute.path = PATH;
});
afterEach(() => wrapper.unmount());

it('fetches the file with the session, saves it once and shows its name and size', async () => {
  mockGet.mockResolvedValue(answer('attachment; filename="graphe.svg"'));
  await open();
  expect(mockGet).toHaveBeenCalledWith(`/api/mcp-admin/files/${ID}`, expect.objectContaining({ responseType: 'blob' }));
  expect(find('name').text()).toBe('graphe.svg');
  expect(find('size').text()).toBe('mcp.file.kilobytes{"size":"12"}');
  expect(mockSave).toHaveBeenCalledTimes(1);
  expect(mockSave.mock.calls[0][0].name).toBe('graphe.svg');
  // Le contenu n'est jamais dans la page.
  expect(wrapper.html()).not.toContain('<script');
  expect(wrapper.findAll('img, iframe, object, embed')).toHaveLength(0);
  expect(pendingAiFile()).toBeNull();
  await find('save').trigger('click');
  expect(mockSave).toHaveBeenCalledTimes(2);
});

it('says the same thing of an expired, unknown or foreign file', async () => {
  mockGet.mockRejectedValue({ response: { status: 404 } });
  await open();
  expect(find('gone').text()).toContain('mcp.file.goneTitle');
  expect(find('account').text()).toBe('Zoé Martin');
  expect(mockSave).not.toHaveBeenCalled();
  expect(pendingAiFile()).toBeNull();
  await find('switch').trigger('click');
  expect(mockLogout).toHaveBeenCalledTimes(1);
  // La connexion suivante ramène au même fichier.
  expect(pendingAiFile()).toBe(PATH);
});

it('does not call the server for a damaged link', async () => {
  mockRoute.path = '/ai-file/short';
  await open();
  expect(find('gone').exists()).toBe(true);
  expect(mockGet).not.toHaveBeenCalled();
});

it('can be tried again after a failure', async () => {
  mockGet.mockRejectedValueOnce(new Error('network'));
  await open();
  expect(wrapper.find('[role="alert"]').text()).toBe('mcp.file.failed');
  mockGet.mockResolvedValue(answer());
  await find('retry').trigger('click');
  await flushPromises();
  expect(find('name').text()).toBe('actograph.svg');
});

it('comes back to the file after a session that ended', async () => {
  mockGet.mockRejectedValue({ response: { status: 401 } });
  await open();
  expect(pendingAiFile()).toBe(PATH);
  rememberAiFile(null);
});

it('shows only the last file asked for in the same tab', async () => {
  let first!: (value: object) => void;
  mockGet.mockReturnValueOnce(new Promise((resolve) => { first = resolve; }));
  await open();
  mockGet.mockResolvedValue(answer('attachment; filename="second.csv"'));
  mockRoute.path = `/ai-file/${'b'.repeat(22)}`;
  await flushPromises();
  first(answer('attachment; filename="first.csv"'));
  await flushPromises();
  expect(find('name').text()).toBe('second.csv');
  expect(mockSave).toHaveBeenCalledTimes(1);
});
