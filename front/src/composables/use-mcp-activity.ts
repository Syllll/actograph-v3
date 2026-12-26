/**
 * Prévient l'utilisateur de ce que son assistant IA change dans ses chroniques.
 *
 * Fenêtre principale : interroge l'API toutes les 5 secondes, seulement si la
 * fonction est activée et la fenêtre visible. Quand la chronique ouverte a
 * changé, elle devient périmée (`staleObservationIds`) : plus aucune écriture
 * locale ne part, jusqu'au rechargement demandé par l'utilisateur.
 *
 * Panneaux détachés : n'interrogent rien. Ils reçoivent `state:stale` de la
 * fenêtre principale, cessent d'écrire eux aussi, puis redemandent l'état
 * complet une fois la chronique rechargée.
 */
import { effectScope, reactive, watch } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { mcpService, type McpActivityEntry, type McpUndoResult } from '@services/mcp/index.service';
import { isWeb } from 'src/platform/runtime';
import { externalChangeRevision, staleObservationIds } from 'src/utils/observation-mutation-guard';
import { undoneMessage } from 'src/utils/mcp-undone';
import { useMiniGraph } from './use-mini-graph';
import { useObservation } from './use-observation';
import { usePopout } from './use-popout';
import { useWindowSync } from './use-window-sync';

export const MCP_POLL_INTERVAL_MS = 5000;
/** Écrit à chaque activation ou coupure : prévient les autres onglets ouverts. */
const CHANGED_KEY = 'actograph_mcp_changed_at';

export interface McpChangeNotice {
  observationId: number;
  /** `undo` : l'utilisateur a lui-même annulé un changement de l'IA. */
  cause: 'assistant' | 'undo';
  deleted: boolean;
  /** Changement à annuler d'un clic : suppression, ou action confirmée. */
  undoId: number | null;
  busy: boolean;
  failed: boolean;
}

const state = reactive({
  enabled: false,
  notice: null as McpChangeNotice | null,
});

let lastId: number | null = null;
/** Own cursor for projects: a change there marks no chronicle, it only refreshes the open project. */
let lastProjectId: number | null = null;
let run = 0;
/** Lecture du journal en cours : jamais deux à la fois. */
let fetching: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;
let hasSetupWindowSync = false;
/** Annulations faites d'ici, déjà signalées : le relevé suivant les répète. */
const announced = new Set<number>();

export const useMcpActivity = () => {
  const $q = useQuasar();
  const { t } = useI18n();
  const router = useRouter();
  const observation = useObservation();
  const windowSync = useWindowSync();
  const miniGraph = useMiniGraph();

  const currentId = () => observation.sharedState.currentObservation?.id ?? null;

  const broadcastNotice = () => {
    const { notice } = state;
    windowSync.broadcast('state:stale', notice && {
      observationId: notice.observationId,
      cause: notice.cause,
      deleted: notice.deleted,
    });
  };

  const raise = (notice: Pick<McpChangeNotice, 'observationId' | 'cause' | 'deleted' | 'undoId'>) => {
    staleObservationIds.add(notice.observationId);
    state.notice = { ...notice, busy: state.notice?.busy ?? false, failed: false };
    broadcastNotice();
  };

  const clear = () => {
    const { notice } = state;
    if (!notice) return;
    staleObservationIds.delete(notice.observationId);
    state.notice = null;
    broadcastNotice();
  };

  /** Annule, puis signale l'annulation comme n'importe quel autre changement. */
  const undo = async (interventionId: number, includeLater = false): Promise<McpUndoResult> => {
    const result = await mcpService.undo(interventionId, includeLater);
    announced.add(result.interventionId);
    externalChangeRevision.value += 1;
    if (result.observationId === currentId()) {
      raise({
        observationId: result.observationId,
        cause: 'undo',
        deleted: result.state === 'trash',
        undoId: null,
      });
    }
    return result;
  };

  const toast = (items: McpActivityEntry[]) => {
    const byChronicle = new Map(items.map((item) => [item.observationId, item]));
    for (const kind of ['create', 'modify', 'delete'] as const) {
      const entries = [...byChronicle.values()].filter((item) =>
        (item.kind === 'undo' ? 'modify' : item.kind) === kind);
      if (!entries.length) continue;
      const confirmed = entries.filter((item) => item.confirmed);
      $q.notify({
        icon: 'smart_toy',
        color: 'grey-9',
        textColor: 'white',
        position: 'bottom-right',
        message: t(`mcp.toast.${kind}`, { count: entries.length }, entries.length),
        timeout: confirmed.length ? 20000 : 5000,
        actions: [
          ...(confirmed.length ? [{
            label: t('mcp.undo'),
            color: 'white',
            noCaps: true,
            handler: () => { void undoAll(confirmed); },
          }] : []),
          { icon: 'close', color: 'white', round: true, 'aria-label': t('common.close') },
        ],
      });
    }
  };

  /** Hors des préférences, où la liste montre comment revenir. */
  const notifyUndone = (results: McpUndoResult[]) => {
    const key = undoneMessage(results);
    const lost = key !== 'undone';
    const message = t(`mcp.history.${key}`);
    $q.notify({
      type: lost ? 'warning' : 'positive',
      message: lost ? `${message} ${t('mcp.history.undoneElsewhere')}` : message,
      timeout: lost ? 15000 : 5000,
    });
  };

  const undoAll = async (items: McpActivityEntry[]) => {
    try {
      const results: McpUndoResult[] = [];
      for (const item of items) results.push(await undo(item.interventionId));
      notifyUndone(results);
    } catch {
      $q.notify({ type: 'negative', message: t('mcp.toast.undoFailed') });
    }
  };

  /** Annulation faite par l'utilisateur, par exemple dans un autre onglet. */
  const byUser = (item: McpActivityEntry) => item.kind === 'undo' && item.clientName === 'ActoGraph';

  const handle = (items: McpActivityEntry[]) => {
    const news = items.filter((item) => !announced.delete(item.interventionId));
    if (!news.length) return;
    externalChangeRevision.value += 1;
    const open = currentId();
    const mine = news.filter((item) => item.observationId === open);
    const last = mine[mine.length - 1];
    if (last) {
      raise({
        observationId: last.observationId,
        cause: byUser(last) ? 'undo' : 'assistant',
        deleted: last.kind === 'delete',
        undoId: last.confirmed ? last.interventionId : null,
      });
    }
    toast(news.filter((item) => item.observationId !== open && !byUser(item)));
  };

  /** Lit la suite du journal. `except` : chronique dont le changement est déjà traité. */
  const readNews = async (except?: number) => {
    const current = run;
    try {
      const response = await mcpService.activity(lastId ?? undefined);
      if (current !== run) return;
      lastId = response.lastId;
      const projectId = response.lastProjectId;
      if (projectId !== undefined) {
        if (lastProjectId !== null && projectId !== lastProjectId) externalChangeRevision.value += 1;
        lastProjectId = projectId;
      }
      handle(response.items.filter((item) => item.observationId !== except));
    } catch {
      // Serveur local qui redémarre, réseau coupé : le prochain passage dira.
    }
  };

  const fetchNews = async (except?: number) => {
    while (fetching) await fetching;
    fetching = readNews(except).finally(() => { fetching = null; });
    await fetching;
  };

  const schedule = (delay: number) => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!started || !state.enabled || document.hidden) return;
    timer = setTimeout(async () => {
      timer = null;
      // Pendant un rechargement, la chronique ouverte change : attendre la fin.
      if (!state.notice?.busy) await fetchNews();
      if (timer === null) schedule(MCP_POLL_INTERVAL_MS);
    }, delay);
  };

  const apply = (enabled: boolean) => {
    if (state.enabled === enabled) return;
    state.enabled = enabled;
    run += 1;
    lastId = null;
    lastProjectId = null;
    schedule(0);
  };

  /** À appeler quand l'utilisateur active ou coupe la fonction. */
  const setEnabled = (enabled: boolean) => {
    apply(enabled);
    try {
      localStorage.setItem(CHANGED_KEY, String(Date.now()));
    } catch {
      // Sans stockage, un autre onglet ne l'apprendra qu'à son rechargement.
    }
  };

  const onVisibility = () => schedule(0);

  /** Toute erreur vaut « rien à changer ». */
  const readSettings = async () => {
    const current = run;
    try {
      const settings = await mcpService.settings();
      if (!started || current !== run) return;
      const enabled = settings !== null && settings.enabled && settings.available !== false;
      apply(enabled);
      // Web : prolonge le droit d'accès. Bureau : remet le pont à jour.
      if (enabled) await (isWeb ? mcpService.visit() : mcpService.launch());
    } catch {
      // Fonction absente de ce serveur, ou non autorisée : rien à surveiller.
    }
  };

  /** Activée ou coupée dans un autre onglet, où l'écran d'accord s'ouvre toujours. */
  const onStorage = ({ key }: StorageEvent) => {
    if (key === CHANGED_KEY) void readSettings();
  };

  const setupWindowSync = () => {
    if (hasSetupWindowSync) return;
    hasSetupWindowSync = true;
    windowSync.on('hydrate:request', () => {
      if (windowSync.isOwner && state.notice) broadcastNotice();
    });
    windowSync.on('state:stale', (payload: Pick<McpChangeNotice, 'observationId' | 'cause' | 'deleted'> | null) => {
      if (!windowSync.isPopupWindow) return;
      if (state.notice) staleObservationIds.delete(state.notice.observationId);
      if (payload) {
        staleObservationIds.add(payload.observationId);
        state.notice = { ...payload, undoId: null, busy: false, failed: false };
      } else if (state.notice) {
        state.notice = null;
        // Tout ce qui a été diffusé pendant l'avis a été ignoré.
        windowSync.broadcast('hydrate:request');
      }
    });
    if (windowSync.isPopupWindow) return;
    // Chronique fermée autrement (déconnexion, autre chronique) : avis sans objet.
    effectScope(true).run(() => watch(currentId, (id) => {
      const { notice } = state;
      if (notice && !notice.busy && !notice.failed && id !== notice.observationId) clear();
    }));
  };

  /** Une fois par session, dans la fenêtre principale. Toute erreur vaut « désactivé ». */
  const start = async () => {
    setupWindowSync();
    if (windowSync.isPopupWindow) return;
    started = true;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('storage', onStorage);
    await readSettings();
  };

  const stop = () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('storage', onStorage);
    if (windowSync.isPopupWindow) return;
    started = false;
    apply(false);
    clear();
  };

  const replaceStale = async (id: number) => {
    // Ce que l'IA a fait depuis l'avis est compris dans ce rechargement.
    if (state.enabled) await fetchNews(id);
    await observation.methods.reloadStaleObservation(id);
    clear();
  };

  /** Exécute le bouton choisi dans l'avis. `state.notice` peut changer entre-temps. */
  const settle = async (work: () => Promise<void>, onError: (error: any) => void) => {
    if (!state.notice || state.notice.busy) return;
    state.notice.busy = true;
    state.notice.failed = false;
    try {
      await work();
    } catch (error) {
      onError(error);
    } finally {
      if (state.notice) state.notice.busy = false;
    }
  };

  const onReloadError = (error: any) => {
    if (!state.notice) return;
    if (error?.response?.status === 404) state.notice.deleted = true;
    else state.notice.failed = true;
  };

  const reload = async () => {
    const id = state.notice?.observationId;
    if (id === undefined) return;
    await settle(() => replaceStale(id), onReloadError);
  };

  /** Annule le changement signalé, puis recharge la chronique. */
  const undoNoticed = async () => {
    const { observationId, undoId } = state.notice ?? {};
    if (observationId === undefined || undoId == null) return;
    await settle(async () => {
      try {
        const result = await undo(undoId);
        if (undoneMessage([result]) !== 'undone') notifyUndone([result]);
      } catch {
        $q.notify({ type: 'negative', message: t('mcp.toast.undoFailed') });
        return;
      }
      await replaceStale(observationId);
    }, onReloadError);
  };

  /** La chronique est à la corbeille, ou ne se recharge pas : rien à garder ouvert. */
  const closeChronicle = async () => {
    // Ici seulement : `usePopout` lance un contrôle périodique dès l'accueil.
    const popout = usePopout();
    popout.requestClose('buttons');
    popout.requestClose('video');
    miniGraph.requested.value = false;
    await observation.methods.closeObservation();
    clear();
    void router.push({ name: 'user_home' }).catch(() => undefined);
  };

  return { state, start, stop, setEnabled, undo, reload, undoNoticed, closeChronicle };
};
