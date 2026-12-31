import { isWeb } from 'src/platform/runtime';
import { api } from 'src/../lib-improba/boot/axios';

const urlsThatDoNotTriggerLoginRefresh: string[] = [
  '/refreshToken',
  '/current',
  '/login',
  '/users/current',
];

const urlsThatDoNotTriggerLogoutWhenError: string[] = ['/users/current'];

function isInsideUrls(url: string, urls: string[]) {
  for (const shouldNotTriggerUrl of urls) {
    if (url.endsWith(shouldNotTriggerUrl)) return true;
  }
  return false;
}

const LOGIN_REFRESH_TIME_MS = 1000 * 60 * 30; // 30 min

// Un seul renouvellement à la fois : les requêtes parties en même temps, par
// exemple au réveil de l'ordinateur, attendent toutes le même.
let pendingRefresh: Promise<void> | null = null;

function refreshLogin(auth: any): Promise<void> {
  pendingRefresh ??= Promise.resolve(auth.methods.attemptLogin(true)).finally(
    () => {
      pendingRefresh = null;
    }
  );
  return pendingRefresh;
}

async function tryToRefreshLoginToken(auth: any) {
  const lastLogin = new Date(auth.sharedState.loginDate).getTime();
  if (Date.now() - lastLogin < LOGIN_REFRESH_TIME_MS) return;
  // Silencieux : un échec transitoire (backend brièvement occupé) ne doit pas
  // déconnecter l'utilisateur. L'intercepteur 401 gérera la déconnexion si une
  // vraie requête authentifiée échoue ensuite.
  try {
    await refreshLogin(auth);
  } catch (err: any) {
    console.warn('Proactive token refresh failed:', err);
  }
}

export const init = async (auth: { methods: any; sharedState: any }) => {
  // La SPA vient déjà de restaurer la session dans useAuth.init().
  if (!isWeb) {
    try {
      await auth.methods.attemptLogin(true);
    } catch (err: any) {
      const warning = `use-auth/axios: ${err.message ?? err}`;
      console.warn(warning);
    }
  }

  const axiosInstance = api();

  axiosInstance.interceptors.request.use(
    async (request: any) => {
      // IMPORTANT: Always ensure token is in headers before each request
      // This handles cases where the token exists in localStorage but wasn't
      // properly set in axios headers (e.g., after page reload, navigation, etc.)
      const tokenFromStorage = localStorage.getItem('token');
      if (tokenFromStorage && !request.headers.Authorization) {
        request.headers.Authorization = 'Bearer ' + tokenFromStorage;
        // Also update defaults for future requests
        axiosInstance.defaults.headers.common.Authorization = 'Bearer ' + tokenFromStorage;
      }

      const user = auth.sharedState.user;
      const token = auth.sharedState.token || localStorage.getItem('token');
      // console.log(request.url)
      if (
        user &&
        token &&
        auth.sharedState.loginDate &&
        request.method !== 'OPTIONS' &&
        request.url &&
        !isInsideUrls(request.url, urlsThatDoNotTriggerLoginRefresh)
      ) {
        await tryToRefreshLoginToken(auth);
        // After refresh, ensure the token is still in headers
        const refreshedToken = localStorage.getItem('token');
        if (refreshedToken) {
          request.headers.Authorization = 'Bearer ' + refreshedToken;
        }
      }

      return request;
    },
    (error: any) => {
      return Promise.reject(error);
    }
  );

  axiosInstance.interceptors.response.use(
    (response: any) => {
      return response;
    },
    async (error: any) => {
      const requestUrl =
        error?.config?.url || error?.request?.responseURL || '';
      const isAuthUrl =
        isInsideUrls(requestUrl, urlsThatDoNotTriggerLogoutWhenError) ||
        isInsideUrls(requestUrl, urlsThatDoNotTriggerLoginRefresh);
      const is401 = error?.response?.status === 401;

      // Sur 401, on tente une fois de rafraîchir la session avant d'abandonner.
      // Évite la boucle si la requête déjà échouée est elle-même un appel d'auth
      // ou a déjà été réessayée.
      if (
        is401 &&
        !isAuthUrl &&
        error?.config &&
        !error.config._retriedAfterRefresh
      ) {
        error.config._retriedAfterRefresh = true;
        try {
          await refreshLogin(auth);
        } catch {
          // Une seule déconnexion, même si plusieurs requêtes attendaient.
          if (localStorage.getItem('token')) auth.methods.logout();
          return Promise.reject(error);
        }
        const refreshedToken = localStorage.getItem('token');
        if (refreshedToken) {
          error.config.headers = error.config.headers || {};
          error.config.headers.Authorization = 'Bearer ' + refreshedToken;
        }
        return axiosInstance.request(error.config);
      }

      return Promise.reject(error);
    }
  );
};
