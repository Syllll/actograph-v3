import { shallowRef } from 'vue';
import type { RouteLocationNormalized } from 'vue-router';

/**
 * Demande d'accès d'une application d'IA (`/#/connect?request=<jeton scellé>`).
 * Le jeton quitte la barre d'adresse dès l'arrivée et n'est gardé que dans cet
 * onglet, le temps d'une connexion au compte. Il ne doit figurer dans aucune
 * adresse, ni être envoyé au site.
 */
export const CONNECT_PATH = '/connect';
const REQUEST_KEY = 'actograph_connect_request';

function read(): string | null {
  try {
    return sessionStorage.getItem(REQUEST_KEY) || null;
  } catch {
    return null;
  }
}

/** Demande en attente de réponse dans cet onglet. */
export const connectRequest = shallowRef<string | null>(read());

export function setConnectRequest(request: string | null): void {
  connectRequest.value = request || null;
  try {
    if (request) sessionStorage.setItem(REQUEST_KEY, request);
    else sessionStorage.removeItem(REQUEST_KEY);
  } catch {
    // Stockage refusé par le navigateur : la demande ne survivra pas à un rechargement.
  }
}

const cleanAddressBar = () =>
  window.history.replaceState(window.history.state, '', `#${CONNECT_PATH}`);

/**
 * À appeler avant la création du routeur : la restauration de session, qui
 * précède la première navigation, peut recharger la page et perdre l'adresse.
 */
export function captureConnectRequest(): void {
  const [, path, query] = /^#([^?]*)\?(.*)$/.exec(window.location.hash) ?? [];
  if (!query || !/^\/?connect\/?$/i.test(path)) return;
  setConnectRequest(new URLSearchParams(query).get('request'));
  cleanAddressBar();
}

/** Même chose quand le lien est ouvert dans un onglet où l'application tourne déjà. */
export function connectGuard(to: Pick<RouteLocationNormalized, 'name' | 'query' | 'hash'>) {
  if (to.name !== 'mcp_connect' || (!Object.keys(to.query).length && !to.hash)) return true;
  if ('request' in to.query) {
    setConnectRequest(typeof to.query.request === 'string' ? to.query.request : null);
  }
  cleanAddressBar();
  return { path: CONNECT_PATH, replace: true };
}
