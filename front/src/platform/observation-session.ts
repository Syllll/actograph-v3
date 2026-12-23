import { onScopeDispose, ref, watch } from 'vue';
import type { useObservation } from 'src/composables/use-observation';
import { getWebSessionId } from './web-session';
import { ATELIER_ROUTE_NAME, resolveRestoredRouteName } from 'src/composables/use-chronicle-interface/routes';

const key = 'actograph.activeObservation';
const pages = ['user_protocol', 'user_observation', 'user_analyse', 'user_statistics', ATELIER_ROUTE_NAME];

// Save a numeric playhead on pagehide only. Never persist a path, File or blob URL.
export function saveVideoPosition(id: number | undefined, seconds: number) {
  if (id && Number.isFinite(seconds) && seconds >= 0) remember(id, seconds);
}

function remember(id?: number, videoSeconds?: number) {
  try {
    const sessionId = getWebSessionId();
    if (sessionId && id) {
      sessionStorage.setItem(key, JSON.stringify({ sessionId, id, videoSeconds }));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // The browser may disable sessionStorage. Opening chronicles still works.
  }
}

function savedObservation(page: string) {
  if (!pages.includes(page)) return;
  try {
    const record = JSON.parse(sessionStorage.getItem(key) || 'null');
    const sessionId = getWebSessionId();
    if (sessionId && record?.sessionId === sessionId && Number.isSafeInteger(record.id) && record.id > 0) {
      const seconds = record.videoSeconds;
      return {
        id: record.id as number,
        videoSeconds: typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
          ? seconds : undefined,
      };
    }
  } catch {
    // Ignore unavailable storage and incomplete entries from a previous build.
  }
}

type Observation = ReturnType<typeof useObservation>;

/** Called once in the main userspace, before mounting the graph or editor. */
export function useObservationSession(
  page: string,
  state: Pick<Observation['sharedState'], 'currentObservation' | 'readOnlyObservation'>,
  loadObservation: Observation['methods']['loadObservation'],
  home: () => void,
  seek: (seconds: number) => void,
  /** Remplace la page restaurée quand l'écran préféré de la chronique en demande une autre. */
  redirect?: (routeName: string) => void,
) {
  const phase = ref<'ready' | 'loading' | 'failed'>('ready');
  const saved = savedObservation(page);
  const id = saved?.id;
  let leaving = false;

  // Stop tracking changes during navigation. Explicit closes and deletes
  // must still forget the marker while the document remains active.
  const pageHide = () => { leaving = true; };
  const pageShow = (event: PageTransitionEvent) => {
    leaving = false;
    if (event.persisted && getWebSessionId()) window.location.reload();
  };
  const logout = () => remember();
  window.addEventListener('pagehide', pageHide, true);
  window.addEventListener('pageshow', pageShow);
  window.addEventListener('actograph:logout', logout);
  onScopeDispose(() => {
    leaving = true;
    window.removeEventListener('pagehide', pageHide, true);
    window.removeEventListener('pageshow', pageShow);
    window.removeEventListener('actograph:logout', logout);
  });

  watch(() => state.currentObservation?.id, value => {
    if (!leaving && phase.value === 'ready') remember(value);
  }, { flush: 'sync' });

  function abandon() {
    remember();
    home();
    phase.value = 'ready';
  }

  async function restore() {
    if (!id || !getWebSessionId() || phase.value === 'loading') return;
    phase.value = 'loading';
    try {
      // The usual path verifies ownership on the server, acquires the Web
      // Lock and loads protocol and readings. A conflicting lock yields the
      // existing read-only dialog, safely displayed over the home screen.
      await loadObservation(id);
      if (leaving || !getWebSessionId()) return;
      if (state.readOnlyObservation || state.currentObservation?.id !== id) {
        abandon();
        return;
      }
      if (state.currentObservation.videoPath && saved?.videoSeconds) seek(saved.videoSeconds);
      const target = resolveRestoredRouteName(page, state.currentObservation);
      if (target !== page) redirect?.(target);
      phase.value = 'ready';
    } catch (error: any) {
      if (leaving || !getWebSessionId()) return;
      if ([403, 404, 410].includes(error?.response?.status)) abandon();
      else phase.value = 'failed';
    }
  }

  if (id && !state.currentObservation) void restore();
  else remember(state.currentObservation?.id);
  return { phase, restore, abandon };
}
