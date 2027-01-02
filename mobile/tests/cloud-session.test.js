/* eslint-env jest */
const mockPrefs = {};
const mockSecure = {};
jest.mock('@capacitor/core', () => ({
  ...jest.requireActual('@capacitor/core'),
  CapacitorHttp: { post: jest.fn(), request: jest.fn() },
}));
jest.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }) => ({ value: mockPrefs[key] ?? null }),
    set: async ({ key, value }) => { mockPrefs[key] = value; },
    remove: async ({ key }) => { delete mockPrefs[key]; },
  },
}));
jest.mock('capacitor-secure-storage-plugin', () => ({
  SecureStoragePlugin: {
    get: async ({ key }) => {
      if (!(key in mockSecure)) throw new Error('Item with given key does not exist');
      return { value: mockSecure[key] };
    },
    set: jest.fn(),
    remove: async ({ key }) => { delete mockSecure[key]; return { value: true }; },
  },
}));
const { CapacitorHttp } = require('@capacitor/core');
const { SecureStoragePlugin } = require('capacitor-secure-storage-plugin');
const { actographCloudService } = require('../src/services/actograph-cloud.service');
const { useCloud } = require('../src/composables/use-cloud');

describe('cloud session expired', () => {
  const LIST = [{ id: 1, name: 'Terrain.jchronic', date: '2027-01-02T08:00:00Z' }];
  let server, cloud;

  beforeEach(async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    for (const store of [mockPrefs, mockSecure]) Object.keys(store).forEach((key) => delete store[key]);
    SecureStoragePlugin.set.mockImplementation(async ({ key, value }) => { mockSecure[key] = value; return { value: true }; });

    server = { password: 'bon', token: null, count: 0, auth: null, list: null };
    CapacitorHttp.post.mockImplementation(async ({ data }) => {
      if (server.auth) return server.auth();
      if (data.password !== server.password) return { status: 400, data: { message: 'Invalid credentials' } };
      server.token = `t${++server.count}`;
      return { status: 201, data: { value: server.token } };
    });
    CapacitorHttp.request.mockImplementation(async ({ headers }) => {
      if (server.list) return server.list();
      return headers['X-Auth-Token'] === server.token ? { status: 200, data: LIST } : { status: 401, data: {} };
    });

    cloud = useCloud();
    await cloud.methods.logout();
    expect(await cloud.methods.login('a@b.fr', 'bon')).toEqual({ success: true, passwordSaved: true });
    expect(cloud.sharedState).toMatchObject({ isListLoaded: true, needsReconnect: false });
    server.token = 'expired elsewhere';
  });
  afterEach(() => jest.restoreAllMocks());

  test('a valid saved password reconnects silently', async () => {
    await cloud.methods.refreshList();
    expect(cloud.sharedState).toMatchObject({ isAuthenticated: true, needsReconnect: false, error: null });
    expect(cloud.sharedState.remoteChronicles).toHaveLength(1);
  });

  test.each([
    ['refused', () => { server.password = 'nouveau'; }],
    ['missing or unreadable', () => { delete mockSecure.actograph_password; }],
  ])('a %s password asks for it again, never showing an empty cloud', async (_name, breakPassword) => {
    breakPassword();
    await cloud.methods.refreshList();
    expect(cloud.sharedState).toMatchObject({
      isAuthenticated: false, needsReconnect: true, isListLoaded: false, currentEmail: 'a@b.fr',
    });
    expect(await cloud.methods.login('a@b.fr', server.password)).toMatchObject({ success: true });
    expect(cloud.sharedState).toMatchObject({ isAuthenticated: true, needsReconnect: false, isListLoaded: true });
  });

  test.each([
    ['network', () => { throw new Error('Unable to resolve host "actograph.io"'); }],
    ['server', () => ({ status: 503, data: {} })],
    ['captive portal', () => ({ status: 200, data: '<html>Wi-Fi</html>' })],
  ])('a %s failure while reconnecting keeps the session and can be retried', async (_name, fail) => {
    server.auth = fail;
    await cloud.methods.refreshList();
    expect(cloud.sharedState).toMatchObject({ isAuthenticated: true, needsReconnect: false });
    expect(cloud.sharedState.error).toMatch(/réessayez/i);
    server.auth = null;
    await cloud.methods.refreshList();
    expect(cloud.sharedState).toMatchObject({ error: null, isListLoaded: true });
  });

  test('a list that never arrived is not presented as loaded', async () => {
    server.list = () => { throw new Error('timeout'); };
    await cloud.methods.login('a@b.fr', 'bon');
    expect(cloud.sharedState).toMatchObject({ isAuthenticated: true, isListLoaded: false });
    expect(cloud.sharedState.error).toMatch(/injoignable/);
    server.list = () => ({ status: 200, data: '<html>Wi-Fi</html>' });
    await cloud.methods.refreshList();
    expect(cloud.sharedState.isListLoaded).toBe(false);
  });

  test('a password the phone silently failed to save opens the session and is reported', async () => {
    delete mockSecure.actograph_password;
    SecureStoragePlugin.set.mockResolvedValue({ value: true });
    expect(await cloud.methods.login('a@b.fr', 'bon')).toEqual({ success: true, passwordSaved: false });
    SecureStoragePlugin.set.mockRejectedValue(new Error('error'));
    expect(await cloud.methods.login('a@b.fr', 'bon')).toEqual({ success: true, passwordSaved: false });
    expect(cloud.sharedState.isAuthenticated).toBe(true);
  });

  test('a forgotten password asks the site for a reset link', async () => {
    const { actographAuthService } = require('../src/services/actograph-auth.service');
    CapacitorHttp.post.mockResolvedValue({ status: 200, data: { success: true } });
    expect(await actographAuthService.requestPasswordReset('a@b.fr')).toEqual({ success: true });
    expect(CapacitorHttp.post).toHaveBeenLastCalledWith(expect.objectContaining({
      url: 'https://actograph.io/api/auth/forgot-password', data: { username: 'a@b.fr' },
    }));
    CapacitorHttp.post.mockResolvedValue({ status: 429, data: {} });
    expect(await actographAuthService.requestPasswordReset('a@b.fr')).toMatchObject({ success: false, error: expect.stringMatching(/Trop/) });
    CapacitorHttp.post.mockRejectedValue(new Error('offline'));
    expect(await actographAuthService.requestPasswordReset('a@b.fr')).toMatchObject({ success: false, error: expect.stringMatching(/injoignable/) });
  });

  test('a refused login speaks French, and sharing a file also detects the lost session', async () => {
    expect(await cloud.methods.login('a@b.fr', 'faux')).toMatchObject({ success: false, error: 'Email ou mot de passe incorrect.' });
    server.password = 'nouveau';
    CapacitorHttp.post.mockClear();
    const result = await actographCloudService.uploadChronicle('Terrain', '', '{}');
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/session cloud a expiré/) });
    expect(CapacitorHttp.post).toHaveBeenCalledTimes(1);
    expect(cloud.sharedState.needsReconnect).toBe(true);
  });
});
