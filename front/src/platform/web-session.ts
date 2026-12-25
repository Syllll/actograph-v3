import { CONNECT_PATH, connectRequest } from './web-connect';

// The marker is shared with panels. It is not a bearer token. Pin it to this
// document so a tab resuming after a different sign-in cannot inherit access.
export const WEB_SESSION_KEY = 'actograph_session';
export const WEB_NOTICE_KEY = 'actograph_web_notice_session';
let sessionId: string | null = null;

export function bindWebSession(id: string | null): void {
  sessionId = id;
}

export function getWebSessionId(): string | null {
  return sessionId && sessionId === localStorage.getItem(WEB_SESSION_KEY)
    && localStorage.getItem('token') ? sessionId : null;
}

/**
 * Where to go after sign-in. A pending request from an AI application is
 * resumed even when the login address lost its target (expired session, sign-out).
 */
export function webDestination(target: unknown) {
  if (typeof target === 'string' && (target === CONNECT_PATH || /^\/(userspace|popup)\//.test(target))) {
    return target;
  }
  return connectRequest.value ? CONNECT_PATH : { name: 'user_home' };
}
