/** @jest-environment jsdom */
import type { Router } from 'vue-router';

const KEY = 'actograph_connect_request';
let router: Router;
let connect: typeof import('../web-connect');
let session: typeof import('../web-session');
const sharedState = { user: null as object | null };

/** Charge la page à cette adresse, comme le fait le navigateur, avec le vrai routeur et le vrai garde. */
async function load(hash: string, signedIn = false) {
  window.history.replaceState(null, '', hash);
  sharedState.user = signedIn ? { id: 1, roles: ['user'] } : null;
  jest.resetModules();
  jest.doMock('src/platform/runtime', () => ({ isWeb: true, isDesktop: false, isDesktopTest: false }));
  router = require('src/router').default;
  connect = require('../web-connect');
  session = require('../web-session');
  for (const record of router.getRoutes()) if (record.components) record.components.default = {};
  require('@lib-improba/composables/use-auth/router').init(router, { sharedState, methods: {} });
  // Avant toute navigation, l'adresse est déjà propre.
  expect(window.location.href).not.toContain('SEALED');
  await router.push(router.options.history.location);
}
const here = () => router.currentRoute.value;

beforeEach(() => sessionStorage.clear());

it('keeps the request, takes it out of the address and opens the page', async () => {
  await load('#/connect?request=SEALED.a-b_c', true);
  expect(here().name).toBe('mcp_connect');
  expect(here().fullPath).toBe('/connect');
  expect(window.location.hash).toBe('#/connect');
  expect(sessionStorage.getItem(KEY)).toBe('SEALED.a-b_c');
  expect(connect.connectRequest.value).toBe('SEALED.a-b_c');
});

it('survives signing in, without ever showing in the sign-in address', async () => {
  await load('#/connect?request=SEALED');
  expect(here().name).toBe('auth_login');
  expect(here().query).toEqual({ r: '/connect' });
  expect(window.location.href).not.toContain('SEALED');
  sharedState.user = { id: 1, roles: ['user'] };
  await router.replace(session.webDestination(here().query.r));
  expect(here().name).toBe('mcp_connect');
  expect(connect.connectRequest.value).toBe('SEALED');
});

it('survives a session that ends and reloads the sign-in page without a target', async () => {
  await load('#/connect?request=SEALED');
  await load('#/auth/login');
  expect(session.webDestination(here().query.r)).toBe('/connect');
  connect.setConnectRequest(null);
  expect(session.webDestination(here().query.r)).toEqual({ name: 'user_home' });
  expect(sessionStorage.length).toBe(0);
});

it('takes a request opened in a tab where the application already runs', async () => {
  await load('#/userspace/home', true);
  await router.push('/connect?request=SEALED&other=1');
  expect(here().fullPath).toBe('/connect');
  expect(window.location.href).not.toContain('SEALED');
  expect(connect.connectRequest.value).toBe('SEALED');
  await router.push('/connect?request=SEALED2');
  expect(connect.connectRequest.value).toBe('SEALED2');
});

it('does not touch any other address', async () => {
  await load('#/userspace/home?request=x', true);
  expect(here().fullPath).toBe('/userspace/home?request=x');
  expect(sessionStorage.length).toBe(0);
});

it('does not exist on the desktop', () => {
  jest.resetModules();
  jest.doMock('src/platform/runtime', () => ({ isWeb: false, isDesktop: true, isDesktopTest: false }));
  const routes = require('src/router/routes').default;
  expect(JSON.stringify(routes)).not.toContain('/connect');
  expect(JSON.stringify(routes)).not.toContain('/ai-file');
});

describe('a file prepared by the assistant', () => {
  const FILE = `/ai-file/${'aB3-_'.repeat(5)}`;

  it('opens for a signed-in user, and asks others to sign in first', async () => {
    await load(`#${FILE}`, true);
    expect(here().name).toBe('mcp_file');
    await load(`#${FILE}`);
    expect(here().name).toBe('auth_login');
    expect(here().query).toEqual({ r: FILE });
    expect(session.webDestination(here().query.r)).toBe(FILE);
  });

  it('is found again after a session that ends and reloads the sign-in page', async () => {
    await load(`#${FILE}`);
    await load('#/auth/login');
    expect(session.webDestination(undefined)).toBe(FILE);
    connect.setConnectRequest('SEALED');
    expect(session.webDestination(undefined)).toBe('/connect');
  });

  it.each(['/ai-file/short', `${FILE}?x=1`, `${FILE}/..`, `${FILE}/../../admin`])('does not remember %s', async (path) => {
    await load(`#${path}`);
    expect(sessionStorage.length).toBe(0);
  });
});

it('waits for the notice of the web version before opening something over it', async () => {
  await load('#/auth/login');
  const action = jest.fn();
  session.afterWebNotice(action);
  expect(action).toHaveBeenCalledTimes(1);
  session.webNoticeOpen.value = true;
  session.afterWebNotice(action);
  expect(action).toHaveBeenCalledTimes(1);
  for (const open of [false, true, false]) {
    session.webNoticeOpen.value = open;
    await Promise.resolve();
  }
  expect(action).toHaveBeenCalledTimes(2);
});

describe('where to go after signing in', () => {
  beforeEach(() => load('#/auth/login'));

  it.each(['/connect', `/ai-file/${'a'.repeat(22)}`, '/userspace/analyse', '/popup/buttons?observationId=12'])('accepts %s', (target) => {
    expect(session.webDestination(target)).toBe(target);
  });

  it.each([
    '//evil', '//evil/connect', '/connect/../admin', '/connect/', '/connect?request=x', '/connect#x',
    '/connect\n', ' /connect', 'connect', '/Connect', '/connected', 'https://evil.test/connect',
    'https://evil.test/userspace/', 'javascript:alert(1)', '/admin', '/', '', undefined, null,
    ['/connect'], { path: '/connect' },
    '/ai-file/', `/ai-file/${'a'.repeat(21)}`, `/ai-file/${'a'.repeat(22)}/x`, `/ai-file/${'a'.repeat(22)}?x=1`,
    `/ai-file/${'a'.repeat(22)}#x`, `/ai-file/${'a'.repeat(22)}\n`, `//ai-file/${'a'.repeat(22)}`,
    `/ai-file/${'a'.repeat(22)}%2e`, `/AI-FILE/${'a'.repeat(22)}`, `/ai-file/../${'a'.repeat(22)}`,
  ])('refuses %p', (target) => {
    expect(session.webDestination(target)).toEqual({ name: 'user_home' });
  });
});
