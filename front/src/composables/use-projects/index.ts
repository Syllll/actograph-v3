import { computed, onUnmounted, shallowRef, watch, inject, provide, type InjectionKey } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Notify } from 'quasar';
import { projectKind, type ProjectKind } from '@actograph/core';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import { useObservation } from '../use-observation';
import { useChronicleNavigation } from '../use-chronicle-navigation';
import { useWindowSync } from '../use-window-sync';
import { useLeaveRecording } from '../use-leave-recording';
import { usePopout } from '../use-popout';
import { useMiniGraph } from '../use-mini-graph';
import { useAppResume } from '../use-app-resume';
import {
  deletingObservationIds,
  externalChangeRevision,
  observationDeletionRevision,
  waitForObservationTasks,
} from 'src/utils/observation-mutation-guard';
import { projectService, type Summary } from '@services/projects/index.service';
import { current, summaries, pending, reset, notice, useProjectData } from './data';
import { saveFile } from '@services/projects/save';

export const editor = shallowRef<{
  mode: 'create' | 'edit' | 'add' | 'compare';
  id?: number;
  preset?: number;
  /** Goes straight to the groups of this situation. */
  kind?: ProjectKind;
}>();
const pages: Record<string, string> = {
  user_protocol: 'project_protocol',
  user_observation: 'project_groups',
  user_analyse: 'project_compare',
  user_statistics: 'project_statistics',
  user_atelier: 'project_compare',
};
/** What a chronicle shows when it is opened from a page of the project (Groups: its usual screen). */
const chronicleOf: Record<string, string> = {
  project_compare: 'user_analyse',
  project_statistics: 'user_statistics',
  project_protocol: 'user_protocol',
};
const pageNames = ['compare', 'groups', 'statistics', 'protocol'] as const;
const icons = {
  compare: 'mdi-compare-horizontal',
  groups: 'mdi-view-column-outline',
  statistics: 'mdi-chart-box',
  protocol: 'mdi-tag-text-outline',
};
const iconsTogether: Partial<typeof icons> = {
  compare: 'mdi-chart-timeline',
  groups: 'mdi-format-list-bulleted',
};

/** A spinner for an opening that lasts, so a click never seems ignored. */
async function withProgress<T>(label: string, work: () => Promise<T>) {
  let dismiss: (() => void) | undefined;
  const timer = setTimeout(() => {
    dismiss = Notify.create({ spinner: true, message: label, timeout: 0, group: false });
  }, 400);
  try {
    return await work();
  } finally {
    clearTimeout(timer);
    dismiss?.();
  }
}

const projectKey: InjectionKey<ReturnType<typeof createNavigation>> = Symbol('projects');
export function useProjects() {
  return inject(projectKey, null) ?? createNavigation();
}
function createNavigation(nav = useChronicleNavigation()) {
  const router = useRouter();
  const { t } = useI18n();
  const observation = useObservation();
  const { sharedState, methods } = observation;
  const sync = useWindowSync();
  const popout = usePopout();
  const mini = useMiniGraph();
  const { leaveRecording } = useLeaveRecording();
  const data = useProjectData();
  const opened = computed(() => sharedState.currentObservation);
  const inProject = computed(
    () => !!opened.value && !!current.value?.members.some((m) => m.observationId === opened.value?.id)
  );
  const route = () => String(router.currentRoute.value.name);
  /** The page of the project the user left to open a chronicle: the way back leads there. */
  let origin: string | undefined;
  const labels = {
    compare: 'compare.nav',
    groups: 'compare.arrange',
    statistics: 'projects.statistics',
    protocol: 'compare.words',
  };
  const labelsTogether: Partial<typeof labels> = {
    compare: 'compare.navNone',
    groups: 'projects.chronicles',
  };
  /** The chronicles are only seen together: no page speaks of comparison or groups. */
  const together = computed(() => !!current.value && projectKind(current.value) === 'none');
  const steps = computed(() =>
    pageNames.map((id) => {
      const key = 'project_' + id;
      const icon = (together.value && iconsTogether[id]) || icons[id];
      const label = t((together.value && labelsTogether[id]) || labels[id]);
      return {
        key,
        icon,
        label,
        short:
          id === 'statistics'
            ? t('web.mobile.stats')
            : id === 'compare' && together.value
            ? t('compare.navNoneShort')
            : label,
        cta: label,
        isActive: () => route() === key,
        go: () => router.push({ name: key }),
        badge: id === 'protocol' ? pending.value.length : 0,
      };
    })
  );
  async function leave() {
    if (sync.isPopupWindow || sharedState.loading || deletingObservationIds.size) return false;
    const id = opened.value?.id;
    if (!id) return !sharedState.readOnlyObservation || methods.closeObservation();
    if (!sync.isOwner || !(await leaveRecording())) return false;
    try {
      popout.requestClose('buttons');
      popout.requestClose('video');
      mini.requested.value = false;
      await observation.readings.methods.settleReadings();
      await observationGraphMetaPersistQueue.whenIdle(id);
      await waitForObservationTasks(id);
      return opened.value?.id === id && (await methods.closeObservation());
    } catch (e) {
      data.report(e);
      return false;
    }
  }
  async function open(id: number, name = 'project_compare') {
    if (!(await leave())) return;
    origin = undefined;
    const stillOpening = () => !sharedState.loading && !opened.value && !sharedState.readOnlyObservation;
    const loaded = await withProgress(t('projects.opening'), () => data.load(id, stillOpening));
    if (!stillOpening()) return;
    if (loaded && current.value?.id === id) await router.push({ name });
    else if (pages[route()]) await router.replace({ name: 'user_home' });
  }
  async function close() {
    if (!(await leave())) return;
    origin = undefined;
    await router.push({ name: 'user_home' });
    data.forget();
  }
  // Associer la page demandée à ce dialogue précis, même si plusieurs
  // tentatives sont nécessaires pour obtenir le verrou de l'autre onglet.
  const retryPages = new WeakMap<object, string | undefined>();
  async function loadMember(id: number, name?: string) {
    try {
      await methods.loadObservation(id);
      if (sharedState.readOnlyObservation?.id === id) retryPages.set(sharedState.readOnlyObservation, name);
      if (opened.value?.id === id) await nav.openFromProject(name);
      else if (pages[route()]) await router.replace({ name: 'project_compare' });
    } catch (e) {
      data.report(e);
      await router.replace({ name: 'project_compare' });
    }
  }
  async function openChronicle(id: number, name?: string) {
    const here = route();
    if (here.startsWith('project_')) origin = here;
    if (await leave()) await loadMember(id, name ?? chronicleOf[here]);
  }
  async function retryChronicle() {
    const locked = sharedState.readOnlyObservation;
    if (!locked || sharedState.loading) return;
    // Garder le modèle en lecture seule jusqu'à loadObservation pour que
    // celui-ci attende la libération du verrou lors de la nouvelle tentative.
    if (retryPages.has(locked) && current.value) return loadMember(locked.id, retryPages.get(locked));
    await methods.loadObservation(locked.id);
    if (opened.value?.id === locked.id) await nav.openPreferredScreen();
  }
  async function importProject(path: string) {
    if (!(await leave())) return;
    try {
      const imported = await withProgress(t('projects.importing'), () => projectService.importFile(path));
      await data.refresh();
      await open(imported.id);
      notice(t('projects.imported', imported.chroniclesCreated ?? 0));
    } catch (e) {
      data.report(e);
    }
  }
  async function exportProject(item: Pick<Summary, 'id' | 'name'> = current.value!) {
    try {
      const done = await saveFile(item.name, 'jproject', await projectService.exportFile(item.id));
      if (done) notice(t('projects.exported'));
    } catch (e) {
      data.report(e);
    }
  }
  return {
    ...data,
    opened,
    inProject,
    steps,
    goTo: (page: (typeof pageNames)[number]) => router.push({ name: 'project_' + page }),
    leave,
    open,
    close,
    openChronicle,
    retryChronicle,
    importProject,
    exportProject,
    back: () => current.value && open(current.value.id, origin ?? pages[route()] ?? 'project_compare'),
  };
}

// Only installed in the main userspace, never in detached panels.
export function useProjectContext() {
  const router = useRouter();
  const { t } = useI18n();
  const nav = useChronicleNavigation();
  const p = createNavigation(nav);
  provide(projectKey, p);
  const { sharedState } = useObservation();
  let again = false;
  const refresh = async () => {
    if (p.busy.value) {
      // Taken up again when the running save ends, never dropped.
      again = true;
      return;
    }
    await p.refresh();
    const id = current.value?.id;
    if (!id) return;
    if (!summaries.value.some((item) => item.id === id)) {
      p.forget();
      if (String(router.currentRoute.value.name).startsWith('project_'))
        await router.replace({ name: 'user_home' });
      notice(t('projects.gone'));
    } else {
      const before = current.value?.revision;
      if ((await p.load(id)) && before && current.value?.revision !== before)
        notice(t('projects.refreshed'));
    }
  };
  watch(p.busy, (busy) => {
    if (!busy && again) {
      again = false;
      void refresh();
    }
  });
  void p.refresh();
  useAppResume(refresh);
  watch([externalChangeRevision, observationDeletionRevision], refresh);
  watch([() => p.opened.value?.id, p.inProject], ([id, inside]) => {
    if (id && !inside) {
      p.forget();
      if (String(router.currentRoute.value.name).startsWith('project_'))
        void nav.replaceWithChronicleHome();
    }
  });
  const remove = router.beforeEach(async (to) => {
    const name = String(to.name);
    if (name.startsWith('project_')) {
      if (!current.value) return { name: 'user_home' };
      if (p.opened.value) {
        const id = current.value.id;
        if (!(await p.leave())) return false;
        if (!(await p.load(id))) return { name: 'user_home' };
      }
    }
    if (pages[name] && !p.opened.value && !sharedState.loading)
      return { name: current.value ? pages[name] : 'user_home', replace: true };
    return true;
  });
  onUnmounted(() => {
    remove();
    reset();
    editor.value = undefined;
  });
}
