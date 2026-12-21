/**
 * Use Popout Composable
 * =====================
 *
 * Suit l'état d'incrustation des panneaux (vidéo / boutons) dans des fenêtres
 * OS séparées. La fenêtre principale (owner) utilise cet état pour masquer le
 * panneau correspondant et afficher un emplacement "incrusté ailleurs", puis le
 * réintégrer automatiquement quand la fenêtre pop-out se ferme.
 *
 * La communication passe par le bus `use-window-sync` :
 * - `popout:opened` / `popout:alive` : un panneau est ouvert dans une fenêtre
 *   séparée (heartbeat régulier pour détecter une fermeture brutale).
 * - `popout:closed` : la fenêtre pop-out se ferme proprement.
 * - `popout:close-requested` : l'owner demande à la fenêtre pop-out de se fermer,
 *   même si la référence `Window` locale a été perdue après un refresh.
 *
 * Un nettoyage par expiration (staleness) côté owner réintègre le panneau si la
 * fenêtre pop-out a disparu sans envoyer `popout:closed` (crash, kill, etc.).
 */
import { reactive, watch, effectScope } from 'vue';
import { isWeb } from 'src/platform/runtime';
import { initialPanelTimeout, panelGone } from '@utils/panel-window';
import { useWindowSync } from '../use-window-sync';

export type PopoutComponent = 'video' | 'buttons';

const COMPONENTS: PopoutComponent[] = ['video', 'buttons'];

// Heartbeat émis par la fenêtre pop-out, et délai au-delà duquel l'owner
// considère la fenêtre comme disparue.
const HEARTBEAT_INTERVAL_MS = 2000;
const STALE_TIMEOUT_MS = 6000;

const opening = new Set<PopoutComponent>();
const windows: Record<PopoutComponent, Window | null> = { video: null, buttons: null };
const sharedState = reactive({
  videoHidden: false,
  video: false,
  buttons: false,
});

const lastSeen: Record<PopoutComponent, number> = {
  video: 0,
  buttons: 0,
};

let initialized = false;

const resetPanel = (component: PopoutComponent) => {
  opening.delete(component);
  windows[component] = null;
  sharedState[component] = false;
  lastSeen[component] = 0;
  if (component === 'video') sharedState.videoHidden = false;
};

const isPopoutComponent = (value: unknown): value is PopoutComponent =>
  value === 'video' || value === 'buttons';

const ensureInitialized = () => {
  if (initialized) return;
  initialized = true;

  const windowSync = useWindowSync();

  const markSeen = (component: PopoutComponent) => {
    opening.delete(component);
    sharedState[component] = true;
    lastSeen[component] = Date.now();
  };

  windowSync.on('popout:opened', (payload: { component?: unknown }) => {
    if (isPopoutComponent(payload?.component)) markSeen(payload.component);
  });
  windowSync.on('popout:alive', (payload: { component?: unknown }) => {
    if (isPopoutComponent(payload?.component)) markSeen(payload.component);
  });
  windowSync.on('popout:closed', (payload: { component?: unknown }) => {
    if (isPopoutComponent(payload?.component)) {
      resetPanel(payload.component);
    }
  });

  if (isWeb) {
    windowSync.on('popout:video-hidden', (hidden) => {
      sharedState.videoHidden = hidden === true;
    });
    // Le suivi persiste pendant les changements de vue du même document.
    effectScope(true).run(() => watch(windowSync.ownerId, () => {
      for (const component of COMPONENTS) {
        windows[component]?.close();
        resetPanel(component);
      }
    }, { flush: 'sync' }));
  }
  if (!windowSync.isPopupWindow && typeof window !== 'undefined') {
    const checkPanels = () => {
      for (const component of COMPONENTS) {
        const timedOut = opening.has(component) && initialPanelTimeout(lastSeen[component], 150000);
        if (timedOut || (sharedState[component] && panelGone(windows[component], lastSeen[component], STALE_TIMEOUT_MS))) {
          if (timedOut) windows[component]?.close();
          resetPanel(component);
          if (isWeb) windowSync.broadcast('popout:closed', { component });
        }
      }
    };
    window.setInterval(checkPanels, HEARTBEAT_INTERVAL_MS);
    if (isWeb) document.addEventListener('visibilitychange', checkPanels);
  }
};

export const usePopout = () => {
  ensureInitialized();
  const windowSync = useWindowSync();

  /** Marque (et diffuse) l'ouverture d'un panneau dans une fenêtre séparée. */
  const markOpened = (component: PopoutComponent, popup?: Window) => {
    if (isWeb && popup) {
      windows[component] = popup;
      opening.add(component);
    }
    sharedState[component] = true;
    lastSeen[component] = Date.now();
    windowSync.broadcast('popout:opened', { component });
  };

  /** Marque (et diffuse) la fermeture d'un panneau incrusté. */
  const markClosed = (component: PopoutComponent) => {
    resetPanel(component);
    windowSync.broadcast('popout:closed', { component });
  };

  /** Demande à la fenêtre pop-out de se fermer elle-même. */
  const requestClose = (component: PopoutComponent) => {
    windowSync.broadcast('popout:close-requested', { component });
  };

  /** Signale que la fenêtre pop-out est toujours vivante (heartbeat). */
  const heartbeat = (component: PopoutComponent) => {
    windowSync.broadcast('popout:alive', { component });
    if (isWeb && component === 'video') {
      windowSync.broadcast('popout:video-hidden', document.visibilityState === 'hidden');
    }
  };

  return {
    sharedState,
    windows,
    ownerId: windowSync.ownerId,
    heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
    markOpened,
    markClosed,
    requestClose,
    heartbeat,
  };
};
