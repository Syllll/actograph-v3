import axios, { AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { Notify } from 'quasar';
import { api } from '@lib-improba/boot/axios';
import { useLicense } from 'src/composables/use-license';
import { createWebAuth } from '../web';
import { getWebSessionId, WEB_SESSION_KEY } from 'src/platform/web-session';
import { actographAuthService } from '@services/cloud';
import { desktopFetch } from 'src/utils/desktop-fetch';

jest.mock('@lib-improba/boot/axios', () => ({ api: jest.fn() }));
jest.mock('src/platform/runtime', () => ({ isWeb: true, cloudEnabled: false }));
jest.mock('src/utils/desktop-fetch', () => ({ desktopFetch: jest.fn() }));
jest.mock('quasar', () => ({ Notify: { create: jest.fn() } }));

const env = process.env;
let client: AxiosInstance;
let auth: ReturnType<typeof createWebAuth>;
let state: Parameters<typeof createWebAuth>[0];
const values = new Map<string, string>();
const site = () => jest.spyOn(axios, 'post');
const response = (config: InternalAxiosRequestConfig, data: unknown): AxiosResponse =>
  ({ config, data, status: 200, statusText: 'OK', headers: {} });

beforeEach(() => {
  jest.useFakeTimers();
  process.env = { ...env, SITE_API_URL: 'https://site.test/api', API_URL: 'https://app.test/api' };
  values.clear();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
    window: Object.assign(new EventTarget(), {
      location: { reload: jest.fn() }, history: { replaceState: jest.fn() },
    }),
    document: Object.assign(new EventTarget(), { body: { hidden: false } }),
  });
  client = axios.create({
    adapter: jest.fn(async config => {
      if (config.url === '/security/web/session') {
        expect(JSON.parse(config.data)).toEqual({ siteToken: 'SITE' });
        expect(config.headers.Authorization).toBeUndefined();
        return response(config, { token: 'APP' });
      }
      if (config.url === '/auth-jwt/refreshToken') return response(config, { token: 'NEW' });
      expect(config.url).toBe('https://app.test/api/users/current');
      expect(config.headers.Authorization).toBe('Bearer ' + values.get('token'));
      return response(config, { id: 2, roles: ['user'] });
    }),
  });
  (api as jest.Mock).mockReturnValue(client);
  site().mockResolvedValue({ data: { token: 'SITE' } });
  jest.spyOn(axios, 'delete').mockResolvedValue({});
  state = { restoreFailed: false, user: null, token: null, loginDate: null };
  auth = createWebAuth(state);
});

afterEach(() => {
  process.env = env;
  jest.useRealTimers();
  jest.restoreAllMocks();
  for (const key of ['window', 'document', 'localStorage']) Reflect.deleteProperty(globalThis, key);
});

test('échange du jeton seul, révocation et effacement du document et des identifiants', async () => {
  await auth.init();
  expect(client.defaults.adapter).not.toHaveBeenCalled();
  await auth.login('student', 'password');
  expect(axios.post).toHaveBeenCalledWith('/auth/login', { username: 'student', password: 'password' },
    expect.objectContaining({ baseURL: 'https://site.test/api' }));
  expect(values).toEqual(new Map([[WEB_SESSION_KEY, getWebSessionId()], ['token', 'APP']]));
  expect(state.user?.id).toBe(2);
  const listener = jest.fn();
  window.addEventListener('actograph:logout', listener);
  await auth.logout();
  expect(axios.delete).toHaveBeenCalledWith('/security/web/session',
    expect.objectContaining({ headers: { Authorization: 'Bearer APP' } }));
  expect(listener).toHaveBeenCalledTimes(1);
  expect(state.user).toBeNull();
  expect(client.defaults.headers.common.Authorization).toBeUndefined();
  expect(values.size).toBe(0);
  expect(window.location.reload).toHaveBeenCalled();
  await expect(client.get('/observations')).rejects.toThrow('Session ended');
});

test('un échec sur le site ne déclenche aucune connexion locale ni stockage', async () => {
  await auth.init();
  site().mockRejectedValue({ response: { status: 401 } });
  await expect(auth.login('student', 'wrong')).rejects.toMatchObject({ response: { status: 401 } });
  expect(client.defaults.adapter).not.toHaveBeenCalled();
  expect(values.size).toBe(0);
});

test('après restauration un autre compte ne peut pas hériter du document', async () => {
  values.set(WEB_SESSION_KEY, 'A');
  values.set('token', 'APP');
  await auth.init();
  expect(state.token).toBe('NEW');
  values.set(WEB_SESSION_KEY, 'B');
  values.set('token', 'OTHER');
  expect(getWebSessionId()).toBeNull();
  await expect(client.get('/observations')).rejects.toThrow('Session ended');
  window.dispatchEvent(new Event('storage'));
  expect(state.user).toBeNull();
  expect(document.body.hidden).toBe(true);
  expect(values.get('token')).toBe('OTHER');
  expect(axios.delete).not.toHaveBeenCalled();
});

test('un renouvellement en retard ne recrée pas la session', async () => {
  await auth.init();
  await auth.login('student', 'password');
  let respond!: () => void;
  let ready!: () => void;
  const started = new Promise<void>(resolve => { ready = resolve; });
  client.defaults.adapter = config => new Promise(resolve => {
    respond = () => resolve(response(config, { token: 'LATE' }));
    ready();
  });
  const result = auth.refreshOnce();
  await started;
  await auth.logout();
  respond();
  await expect(result).rejects.toThrow('Session ended');
  expect(values.size).toBe(0);
});

test('limite atteinte, erreur traduite sans divulguer les en-têtes Axios', async () => {
  await auth.init();
  await auth.login('student', 'password');
  client.defaults.adapter = config => Promise.reject({
    config, response: { status: 403, data: { code: 'OBSERVATION_QUOTA_EXCEEDED', limit: 50 } },
  });
  await expect(client.post('/observations')).rejects.toThrow('web.quota');
  expect(Notify.create).toHaveBeenCalledWith({ type: 'warning', message: 'web.quota' });
});

test('les services cloud ne peuvent ni envoyer ni mémoriser les identifiants', async () => {
  await actographAuthService.init();
  expect(await actographAuthService.login('student', 'password')).toEqual({ success: false });
  expect(await actographAuthService.tryAutoReconnect()).toBe(false);
  expect(desktopFetch).not.toHaveBeenCalled();
  expect(values.size).toBe(0);
});

test.each([429, 503, undefined])('une panne de restauration (%s) isole uniquement le document courant', async status => {
  values.set(WEB_SESSION_KEY, 'A');
  values.set('token', 'APP');
  client.defaults.adapter = config => Promise.reject({ config, response: status ? { status } : undefined });
  await auth.init();
  window.dispatchEvent(new Event('pageshow'));
  expect(state).toMatchObject({ restoreFailed: true, user: null, token: null });
  expect(getWebSessionId()).toBeNull();
  expect(values.get('token')).toBe('APP');
  expect(values.get(WEB_SESSION_KEY)).toBe('A');
  expect(window.location.reload).not.toHaveBeenCalled();
  await expect(client.get('/observations')).rejects.toThrow('Session ended');
  expect(axios.delete).not.toHaveBeenCalled();
});

test('la révocation confirmée par le serveur efface la session partagée', async () => {
  values.set(WEB_SESSION_KEY, 'A');
  values.set('token', 'APP');
  client.defaults.adapter = config => Promise.reject({ config, response: { status: 401 } });
  await auth.init();
  expect(values.size).toBe(0);
  expect(window.location.reload).toHaveBeenCalled();
  expect(state.restoreFailed).toBe(false);
});

test('les droits web expirent pendant la session et sont effacés à la déconnexion', async () => {
  const license = useLicense();
  values.set(WEB_SESSION_KEY, 'A');
  values.set('token', 'APP');
  client.defaults.adapter = async config => response(config, config.url === '/auth-jwt/refreshToken'
    ? { token: 'NEW' } : { id: 2, roles: ['user'], webProfessionalMs: 10000 });
  await auth.init();
  expect(license.isProfessionalAccess.value).toBe(true);
  expect(license.sharedState.license).toBeNull();
  jest.advanceTimersByTime(10000);
  expect(license.isStudentAccess.value).toBe(true);
  await auth.logout();
  expect(license.sharedState.type).toBeNull();
});
