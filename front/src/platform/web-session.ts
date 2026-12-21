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

export function webDestination(target: unknown) {
  return typeof target === 'string' && /^\/(userspace|popup)\//.test(target)
    ? target : { name: 'user_home' };
}
