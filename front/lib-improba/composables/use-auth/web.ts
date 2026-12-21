import type { AxiosInstance } from 'axios';
import { Notify } from 'quasar';
import { api } from '@lib-improba/boot/axios';
import authService from '@services/users/auth.service';
import { UserService } from '@services/users/user.service';
import type { IUser } from '@services/users/user.interface';
import { bindWebSession, getWebSessionId, WEB_NOTICE_KEY, WEB_SESSION_KEY } from 'src/platform/web-session';
import { useLicense } from 'src/composables/use-license';
import { serviceT } from 'src/i18n/service-translate';

type Session = { user: IUser | null; token: string | null; loginDate: Date | null; restoreFailed: boolean };
const tokenKey = 'token';
const refreshInterval = 25 * 60 * 1000;

export function createWebAuth(state: Session) {
  const client: AxiosInstance = api();
  let ending = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let refreshing: Promise<void> | null = null;
  let activeId: string | null = null;

  function clearDocument() {
    ending = true;
    clearInterval(timer);
    state.user = state.loginDate = state.token = null;
    state.restoreFailed = false;
    delete client.defaults.headers.common.Authorization;
    useLicense().methods.clearAccess();
    bindWebSession(null);
    window.dispatchEvent(new Event('actograph:logout'));
    // Includes open dialogs and graphs outside the router view. A new document
    // also discards the in-memory observation, its undo stack and all workers.
    document.body.hidden = true;
    window.history.replaceState(null, '', '#/auth/login');
  }

  async function logout(revoke = true) {
    if (ending) return;
    let token: string | null = null;
    if (activeId && activeId === localStorage.getItem(WEB_SESSION_KEY)) {
      token = localStorage.getItem(tokenKey);
      localStorage.removeItem(WEB_NOTICE_KEY);
      localStorage.removeItem(WEB_SESSION_KEY);
      localStorage.removeItem(tokenKey);
    }
    clearDocument();
    try {
      if (token && revoke) await authService.revokeWebSession(token);
    } catch {
      // Local logout must also work offline. The server enforces expiry.
    } finally {
      window.location.reload();
    }
  }

  function synchronize() {
    if (ending) return;
    if (activeId && (activeId !== localStorage.getItem(WEB_SESSION_KEY) || !localStorage.getItem(tokenKey))) {
      clearDocument();
      window.location.reload();
    } else if (!activeId && localStorage.getItem(WEB_SESSION_KEY)) {
      // Another tab signed in. Do not retain an open login form.
      window.location.reload();
    } else if (activeId && !state.restoreFailed) {
      state.token = localStorage.getItem(tokenKey);
    }
  }

  function suspendDocument() {
    // A failed refresh or profile request does not invalidate other tabs.
    // Keep only the shared credentials for a fresh attempt, with no access
    // to the bridge, business API or protected views in this document.
    if (ending) return;
    state.restoreFailed = true;
    state.user = state.loginDate = state.token = null;
    useLicense().methods.clearAccess();
    bindWebSession(null);
  }

  function requireSession() {
    if (!getWebSessionId()) throw new Error('Session ended');
  }

  async function refresh() {
    requireSession();
    const previous = localStorage.getItem(tokenKey)!;
    const { token } = await authService.refreshToken(previous);
    requireSession();
    if (!token || typeof token !== 'string') throw new Error('Missing session token');
    if (localStorage.getItem(tokenKey) === previous) localStorage.setItem(tokenKey, token);
    state.token = localStorage.getItem(tokenKey);
    state.loginDate = new Date();
  }

  function refreshOnce() {
    if (!refreshing) refreshing = refresh().finally(() => { refreshing = null; });
    return refreshing;
  }

  async function loadUser() {
    const user = await UserService.getCurrentUser();
    requireSession();
    if (!user?.id || !user.roles?.includes('user')) throw new Error('Invalid user');
    useLicense().methods.setWebAccess(user.webProfessionalMs);
    state.user = user;
    state.token = localStorage.getItem(tokenKey);
    state.loginDate = new Date();
    timer = setInterval(() => {
      // Keep the current session on a network failure. A 401 ends it below.
      void refreshOnce().catch(() => undefined);
    }, refreshInterval);
  }

  async function login(username: string, password: string) {
    if (activeId || ending) throw new Error('Session already active');
    const { token } = await authService.login(username, password);
    if (ending || activeId || localStorage.getItem(WEB_SESSION_KEY)) {
      await authService.revokeWebSession(token);
      return;
    }
    activeId = crypto.randomUUID();
    localStorage.setItem(tokenKey, token);
    localStorage.setItem(WEB_SESSION_KEY, activeId);
    bindWebSession(activeId);
    try {
      await loadUser();
    } catch (error) {
      suspendDocument();
      throw error;
    }
  }

  async function init() {
    activeId = localStorage.getItem(WEB_SESSION_KEY);
    bindWebSession(activeId);
    window.addEventListener('storage', synchronize);
    window.addEventListener('pageshow', synchronize);
    document.addEventListener('visibilitychange', synchronize);

    // Never use a default bearer header in the browser. Pin credentials to the
    // current document, including when a suspended tab wakes after sign-out.
    client.interceptors.request.use(async request => {
      if (request.url === '/security/web/session') return request;
      requireSession();
      if (request.url !== '/auth-jwt/refreshToken' && state.loginDate
        && Date.now() - state.loginDate.getTime() >= refreshInterval) {
        await refreshOnce();
        requireSession();
      }
      request.headers.Authorization = 'Bearer ' + localStorage.getItem(tokenKey);
      return request;
    });
    client.interceptors.response.use(response => {
      if (response.config.url !== '/security/web/session') requireSession();
      return response;
    }, error => {
      const { status, data } = error.response ?? {};
      if (status === 401 && activeId && error.config?.url !== '/security/web/session'
        && error.config?.headers?.Authorization === 'Bearer ' + localStorage.getItem(tokenKey)) {
        void logout(false);
      }
      // Services may log a caught error. Do not pass along Axios request
      // headers, the submitted data, or the XHR object.
      const failure = Object.assign(new Error(error.message), { response: { status, data } });
      if (status === 403 && data?.code === 'OBSERVATION_QUOTA_EXCEEDED') {
        failure.message = serviceT('web.quota', { limit: data.limit });
        data.message = failure.message;
        Notify.create({ type: 'warning', message: failure.message });
      }
      return Promise.reject(failure);
    });

    if (!activeId || !localStorage.getItem(tokenKey)) {
      localStorage.removeItem(tokenKey);
      localStorage.removeItem(WEB_NOTICE_KEY);
      localStorage.removeItem(WEB_SESSION_KEY);
      activeId = null;
      useLicense().methods.clearAccess();
      bindWebSession(null);
      return;
    }
    try {
      await refreshOnce();
      await loadUser();
    } catch {
      suspendDocument();
    }
  }

  return { init, login, logout, refreshOnce };
}
