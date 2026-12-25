import { ref, watch } from 'vue';
import { aiFileId, pendingAiFile } from './web-ai-file';
import { CONNECT_PATH, connectRequest } from './web-connect';

// The marker is shared with panels. It is not a bearer token. Pin it to this
// document so a tab resuming after a different sign-in cannot inherit access.
export const WEB_SESSION_KEY = 'actograph_session';
export const WEB_NOTICE_KEY = 'actograph_web_notice_session';
let sessionId: string | null = null;

/** The dialog shown once per session in the main workspace is on screen. */
export const webNoticeOpen = ref(false);

/** Runs now, or once that dialog is closed: a dialog opened over it would hide it. */
export function afterWebNotice(action: () => void): void {
  if (!webNoticeOpen.value) {
    action();
    return;
  }
  const stop = watch(webNoticeOpen, () => {
    stop();
    action();
  });
}

export function bindWebSession(id: string | null): void {
  sessionId = id;
}

export function getWebSessionId(): string | null {
  return sessionId && sessionId === localStorage.getItem(WEB_SESSION_KEY)
    && localStorage.getItem('token') ? sessionId : null;
}

/**
 * Where to go after sign-in. A pending request from an AI application, or a
 * link to a file it prepared, is resumed even when the login address lost its target (expired session, sign-out).
 */
export function webDestination(target: unknown) {
  if (typeof target === 'string' && (target === CONNECT_PATH || aiFileId(target) || /^\/(userspace|popup)\//.test(target))) {
    return target;
  }
  if (connectRequest.value) return CONNECT_PATH;
  return pendingAiFile() ?? { name: 'user_home' };
}
