/**
 * Use Window Sync Composable
 * ==========================
 *
 * Bus de synchronisation temps réel entre fenêtres OS (same-origin) basé sur
 * `BroadcastChannel`. Il permet à la fenêtre principale et aux fenêtres
 * "incrustées" (pop-out vidéo / boutons / relevés, ouvertes via `window.open`)
 * de partager l'état d'une observation sans passer par le backend.
 */
import { isWeb } from 'src/platform/runtime';
import { getWebSessionId } from 'src/platform/web-session';
import { nextTick, ref } from 'vue';
import { v4 as uuidv4 } from 'uuid';

export type WindowSyncMessageType =
  | 'state:observation'
  | 'state:observation-meta'
  | 'state:readings'
  | 'state:protocol'
  | 'state:stale'
  | 'event:video-reading-active'
  | 'popout:video-hidden'
  | 'owner:closed'
  | 'popout:opened'
  | 'popout:closed'
  | 'popout:alive'
  | 'popout:close-requested'
  | 'hydrate:request'
  | 'hydrate:complete';

export interface WindowSyncMessage<T = unknown> {
  senderId: string;
  obsId: number | null;
  type: WindowSyncMessageType;
  payload?: T;
}

type Handler = (payload: any, message: WindowSyncMessage) => void;

const CHANNEL_NAME = 'actograph-window-sync';

const senderId = uuidv4();
const isPopupWindow =
  typeof window !== 'undefined' &&
  !!window.location &&
  (window.location.hash.startsWith('#/popup/') ||
    window.location.href.includes('#/popup/'));
const isOwner = !isPopupWindow;

let currentObsId: number | null = null;
// Un nouveau canal à chaque ouverture empêche un ancien panneau de modifier
// une chronique reprise par un autre onglet (ou après une reconnexion).
const ownerId = ref<string | null>(null);
const ready = ref(!isWeb);
const snapshots = new Set<WindowSyncMessageType>();
const setObservationId = (id: number | null, popupOwner?: string) => {
  if (isWeb) {
    if (isOwner && currentObsId !== null) broadcast('owner:closed');
    channel?.close();
    channel = null;
    ready.value = false;
    ownerId.value = null;
    snapshots.clear();
    if (id !== null) {
      ownerId.value = isOwner ? uuidv4() : popupOwner ?? null;
      ready.value = isOwner;
    }
  }
  currentObsId = id;
  if (isWeb && ownerId.value) ensureChannel();
};
const getObservationId = () => currentObsId;
const canEdit = (id?: number | null) => !isWeb || (ready.value && !!currentObsId
  && currentObsId === id && !!getWebSessionId() && (isOwner || (!!window.opener && !window.opener.closed)));

const suppressDepth = ref(0);
const isApplyingRemote = () => suppressDepth.value > 0;

const applyRemote = <T>(fn: () => T): T => {
  suppressDepth.value++;
  try {
    return fn();
  } finally {
    void nextTick(() => {
      if (suppressDepth.value > 0) suppressDepth.value--;
    });
  }
};

let channel: BroadcastChannel | null = null;
const handlers = new Map<WindowSyncMessageType, Set<Handler>>();

const ensureChannel = (): BroadcastChannel | null => {
  const session = isWeb ? getWebSessionId() : null;
  if (isWeb && (!session || !ownerId.value || !currentObsId)) return null;
  if (channel) return channel;
  if (typeof BroadcastChannel === 'undefined') return null;
  const name = isWeb ? `${CHANNEL_NAME}:${session}:${currentObsId}:${ownerId.value}` : CHANNEL_NAME;
  const activeChannel = new BroadcastChannel(name);
  channel = activeChannel;
  channel.onmessage = (event: MessageEvent<WindowSyncMessage>) => {
    const message = event.data;
    if (!message || message.senderId === senderId) return;
    // A closing desktop panel can still publish its last snapshot after
    // the owner has returned to the project and released the chronicle.
    if (isOwner && currentObsId === null && message.obsId != null && message.type.startsWith('state:')) return;

    if (
      message.obsId != null &&
      currentObsId != null &&
      message.obsId !== currentObsId
    ) {
      return;
    }

    if (isWeb) {
      if (activeChannel !== channel || session !== getWebSessionId() || message.obsId !== currentObsId) return;
      if (isPopupWindow) {
        if (message.type === 'owner:closed') ready.value = false;
        if (message.type === 'hydrate:complete') {
          if (message.payload !== senderId || !snapshots.has('state:readings')
            || !snapshots.has('state:protocol') || !snapshots.has('state:observation')
            || !snapshots.has('state:observation-meta')) return;
          ready.value = true;
        }
      }
    }
    const set = handlers.get(message.type);
    if (set) {
      set.forEach((handler) => {
        try {
          handler(message.payload, message);
          if (isWeb && isPopupWindow && !ready.value) snapshots.add(message.type);
        } catch (error) {
          console.error(`[window-sync] handler error for "${message.type}"`, error);
        }
      });
    }

    // Les composables owner répondent d'abord à `hydrate:request` avec leurs
    // états respectifs. L'accusé permet aux pop-out de n'activer l'interface
    // qu'après réception des snapshots vivants.
    if (message.type === 'hydrate:request' && isOwner && typeof window !== 'undefined') {
      if (isWeb) {
        // Les quatre réponses sont synchrones. Aucun timer en arrière-plan.
        broadcast('hydrate:complete', message.senderId);
      } else {
        window.setTimeout(() => {
          broadcast('hydrate:complete', { observationId: currentObsId });
        }, 0);
      }
    }
  };
  return channel;
};

const safeClone = <T>(value: T): T => {
  if (value === undefined || value === null) return value;
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch (error) {
    console.error('[window-sync] safeClone failed', error);
    return value;
  }
};

const broadcast = (type: WindowSyncMessageType, payload?: unknown) => {
  if (isWeb && type !== 'hydrate:request' && type !== 'popout:closed' && !canEdit(currentObsId)) return;
  const ch = ensureChannel();
  if (!ch) return;
  try {
    ch.postMessage({
      senderId,
      obsId: currentObsId,
      type,
      payload: payload === undefined ? undefined : safeClone(payload),
    } as WindowSyncMessage);
  } catch (error) {
    console.error(`[window-sync] postMessage failed for "${type}"`, error);
  }
};

const on = (type: WindowSyncMessageType, handler: Handler): (() => void) => {
  ensureChannel();
  if (!handlers.has(type)) handlers.set(type, new Set());
  handlers.get(type)!.add(handler);
  return () => {
    handlers.get(type)?.delete(handler);
  };
};

export const useWindowSync = () => {
  return {
    senderId,
    get isOwner() { return isOwner && (!isWeb || ready.value); },
    ownerId,
    canEdit,
    isPopupWindow,
    setObservationId,
    getObservationId,
    broadcast,
    on,
    isApplyingRemote,
    applyRemote,
  };
};
