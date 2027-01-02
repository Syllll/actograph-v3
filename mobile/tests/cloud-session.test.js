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

    // Serveur : `sessions` contient les jetons de session encore ouverts.
    server = { password: 'bon', token: null, count: 0, sessions: new Set(), auth: null, list: null, calls: [] };
    CapacitorHttp.post.mockImplementation(async ({ url, data }) => {
      const path = url.replace('https://actograph.io/api', '');
      server.calls.push(path);
      if (path === '/cloud-sessions/revoke') { server.sessions.delete(data.refreshToken); return { status: 204, data: '' }; }
      if (server.auth) return server.auth();
      if (path === '/cloud-sessions/refresh') {
        if (!server.sessions.has(data.refreshToken)) return { status: 401, data: { code: 'session-expired' } };
        server.token = `t${++server.count}`;
        return { status: 200, data: { accessToken: server.token } };
      }
      if (path !== '/cloud-sessions') return { status: 404, data: {} };
      if (data.password !== server.password) return { status: 401, data: { code: 'invalid-credentials' } };
      server.token = `t${++server.count}`;
      server.sessions.add(`s${server.count}`);
      return { status: 201, data: { accessToken: server.token, refreshToken: `s${server.count}` } };
    });
    CapacitorHttp.request.mockImplementation(async ({ headers }) => {
      if (server.list) return server.list();
      return headers['X-Auth-Token'] === server.token ? { status: 200, data: LIST } : { status: 401, data: {} };
    });

    cloud = useCloud();
    await cloud.methods.logout();
    expect(await cloud.methods.login('a@b.fr', 'bon')).toEqual({ success: true, sessionSaved: true });
    expect(cloud.sharedState).toMatchObject({ isListLoaded: true, needsReconnect: false });
    server.token = 'expired elsewhere';
  });
  afterEach(() => jest.restoreAllMocks());

  test('an open session reconnects silently, and the password is never stored', async () => {
    await cloud.methods.refreshList();
    expect(cloud.sharedState).toMatchObject({ isAuthenticated: true, needsReconnect: false, error: null });
    expect(cloud.sharedState.remoteChronicles).toHaveLength(1);
    expect(JSON.stringify([mockPrefs, mockSecure])).not.toContain('bon');
  });

  test.each([
    ['closed by a password change', () => { server.password = 'nouveau'; server.sessions.clear(); }],
    ['missing or unreadable', () => { delete mockSecure.actograph_session; }],
  ])('a session %s asks for the password, never showing an empty cloud', async (_name, breakSession) => {
    breakSession();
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

  test('a session the phone silently failed to save still opens and is reported', async () => {
    delete mockSecure.actograph_session;
    SecureStoragePlugin.set.mockResolvedValue({ value: true });
    expect(await cloud.methods.login('a@b.fr', 'bon')).toEqual({ success: true, sessionSaved: false });
    SecureStoragePlugin.set.mockRejectedValue(new Error('error'));
    expect(await cloud.methods.login('a@b.fr', 'bon')).toEqual({ success: true, sessionSaved: false });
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
    server.sessions.clear();
    CapacitorHttp.post.mockClear();
    const result = await actographCloudService.uploadChronicle('Terrain', '', '{}');
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/session cloud a expiré/) });
    expect(CapacitorHttp.post).toHaveBeenCalledTimes(1);
    expect(cloud.sharedState.needsReconnect).toBe(true);
  });

  describe('password kept by version 1.3.9 and earlier', () => {
    const { actographAuthService } = require('../src/services/actograph-auth.service');
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    beforeEach(() => {
      delete mockSecure.actograph_session;
      mockSecure.actograph_password = 'bon';
      server.calls = [];
    });

    test('is exchanged for a session at startup, then erased', async () => {
      await actographAuthService.init();
      await settle();
      expect(server.calls).toEqual(['/cloud-sessions']);
      expect(Object.keys(mockSecure)).toEqual(['actograph_session']);
      await cloud.methods.refreshList();
      expect(cloud.sharedState).toMatchObject({ isListLoaded: true, error: null });
    });

    test('is exchanged once even if the list is requested meanwhile', async () => {
      await actographAuthService.init();
      await cloud.methods.refreshList();
      expect(server.calls).toEqual(['/cloud-sessions']);
      expect(cloud.sharedState.isListLoaded).toBe(true);
    });

    test('is kept while the server cannot answer, and erased once refused', async () => {
      server.auth = () => ({ status: 404, data: {} });
      await actographAuthService.tryAutoReconnect();
      expect(mockSecure.actograph_password).toBe('bon');
      server.auth = null;
      server.password = 'nouveau';
      await cloud.methods.refreshList();
      expect(mockSecure).toEqual({});
      expect(cloud.sharedState.needsReconnect).toBe(true);
    });
  });

  test('signing out closes the session on the server and erases everything', async () => {
    await cloud.methods.logout();
    await Promise.resolve();
    expect(server.sessions.size).toBe(0);
    expect([mockPrefs, mockSecure]).toEqual([{}, {}]);
  });

  test('a late answer never reopens an account the user has left', async () => {
    let answer;
    server.auth = () => new Promise((resolve) => { answer = resolve; });
    const refresh = cloud.methods.refreshList();
    while (!answer) await new Promise((resolve) => setImmediate(resolve));
    await cloud.methods.logout();
    answer({ status: 200, data: { accessToken: 'old' } });
    await refresh;
    expect([mockPrefs, mockSecure]).toEqual([{}, {}]);
    expect(cloud.sharedState).toMatchObject({ isAuthenticated: false, needsReconnect: false, currentEmail: null });
  });
});
