import { createMemoryHistory, createRouter, type RouteRecordRaw } from 'vue-router';
import { init as installAuthGuard } from '@lib-improba/composables/use-auth/router';

function makeRouter(mode: 'spa' | 'electron' | 'test', signedIn = false) {
  let routes: RouteRecordRaw[] = [];
  jest.isolateModules(() => {
    jest.doMock('src/platform/runtime', () => ({
      isWeb: mode === 'spa',
      isDesktop: mode !== 'spa',
      isDesktopTest: mode === 'test',
    }));
    routes = require('../routes').default;
  });
  const router = createRouter({ routes, history: createMemoryHistory() });
  // Exécuter les redirections et le vrai garde sans monter les écrans Quasar.
  for (const record of router.getRoutes()) {
    if (record.components) record.components.default = {};
  }
  installAuthGuard(router, {
    sharedState: { user: signedIn ? { id: 1, roles: ['user'] } : null },
    methods: {},
  });
  return router;
}

describe('démarrage selon la cible', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    '/', '/gateway', '/gateway/loading', '/gateway/choose-version',
    '/gateway/activate-pro', '/userspace/analyse', '/popup/mini-graph',
    '/popup/buttons?observationId=12', '/popup/video?observationId=12',
  ])('SPA sans session, %s passe par la connexion', async (path) => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const router = makeRouter('spa');
    await router.push(path);
    expect(router.currentRoute.value.name).toBe('auth_login');
    const destination = path === '/' || path.startsWith('/gateway')
      ? '/userspace/home' : path;
    expect(router.currentRoute.value.query.r).toBe(destination);
  });

  it.each([
    ['/', 'user_home'],
    ['/userspace/license', 'user_home'],
    ['/gateway/loading', 'user_home'],
    ['/userspace/analyse', 'user_analyse'],
    ['/popup/buttons?observationId=12', 'popup'],
    ['/popup/mini-graph', 'mini_graph_popup'],
  ])('SPA connectée, %s ouvre %s', async (path, name) => {
    const router = makeRouter('spa', true);
    await router.push(path);
    expect(router.currentRoute.value.name).toBe(name);
  });

  it('la page de confidentialité est publique uniquement sur le web', async () => {
    const router = makeRouter('spa');
    await router.push('/auth/privacy');
    expect(router.currentRoute.value.name).toBe('web_privacy');
    expect(makeRouter('electron').hasRoute('web_privacy')).toBe(false);
  });

  it('la recette bureau conserve le choix étudiant et interdit le parcours pro', async () => {
    const router = makeRouter('test', true);
    await router.push('/gateway/activate-pro');
    expect(router.currentRoute.value.name).toBe('gateway_choose-version');
    await router.push('/userspace/license');
    expect(router.currentRoute.value.name).toBe('user_home');
  });

  it.each([
    ['/', 'root'],
    ['/gateway', 'gateway_loading'],
    ['/gateway/choose-version', 'gateway_choose-version'],
    ['/gateway/activate-pro', 'gateway_activate-pro'],
    ['/popup/video', 'popup'],
    ['/popup/mini-graph', 'mini_graph_popup'],
  ])('Electron conserve %s vers %s', async (path, name) => {
    const router = makeRouter('electron');
    await router.push(path);
    expect(router.currentRoute.value.name).toBe(name);
  });
});
