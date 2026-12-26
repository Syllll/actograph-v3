import { computed, shallowRef, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Notify } from 'quasar';
import {
  compareProject,
  projectMessages,
  projectRows,
  projectDuplicates,
  type Project,
  type ProjectEdit,
} from '@actograph/core';
import { projectService, type Summary, type Snapshot } from '@services/projects/index.service';
import { confirmDialog } from 'src/utils/dialog-promise';

export const summaries = shallowRef<Summary[]>([]);
export const snapshot = shallowRef<Snapshot>();
export const current = computed(() => snapshot.value?.project);
export const projectsOf = (id: number) => summaries.value.filter((p) => p.observationIds.includes(id));
export const busy = ref(false);
let loadId = 0,
  listId = 0;
export function reset() {
  loadId++;
  listId++;
  snapshot.value = undefined;
  prepared.value = undefined;
  summaries.value = [];
}

const prepared = shallowRef<ReturnType<typeof projectRows>>();
function accept(data: Snapshot, reuse = false) {
  if (!reuse) prepared.value = projectRows(data.project, data.chronicles);
  snapshot.value = data;
}
export const analysis = computed(() =>
  current.value && prepared.value ? compareProject(prepared.value, current.value.groupBy) : undefined
);
export const view = computed(() => analysis.value!);
export const project = computed(() => current.value!);
export const pending = computed(() => analysis.value?.protocol.pending ?? []);

export function useProjectData() {
  const { t, locale } = useI18n();
  const messages = computed(() => projectMessages[locale.value === 'fr' ? 'fr' : 'en']);
  function report(e: unknown) {
    const err = e as {
      response?: { status: number; data?: { message?: string; code?: string } };
      message?: string;
    };
    if (err.response?.data?.code === 'OBSERVATION_QUOTA_EXCEEDED') return;
    const code =
      err.response?.status === 413 ? 'PROJECT_TOO_LARGE' : err.response?.data?.message ?? err.message;
    const msg = messages.value[code as keyof typeof messages.value];
    Notify.create({ type: 'negative', message: typeof msg === 'string' ? msg : t('projects.failed') });
  }
  async function refresh() {
    const seq = ++listId;
    try {
      const data = await projectService.list();
      if (seq === listId) summaries.value = data;
    } catch (e) {
      if (seq === listId) report(e);
    }
  }
  async function load(id: number) {
    const seq = ++loadId;
    try {
      const data = await projectService.analysis(id);
      if (seq !== loadId) return false;
      accept(data);
      return true;
    } catch (e) {
      if (seq === loadId) report(e);
      return false;
    }
  }
  function forget() {
    loadId++;
    snapshot.value = undefined;
    prepared.value = undefined;
  }
  async function save(edit: ProjectEdit, target = project.value): Promise<boolean> {
    if (busy.value || !target) {
      report(new Error('PROJECT_CONFLICT'));
      return false;
    }
    busy.value = true;
    const id = target.id;
    try {
      const next = await projectService.update(target, edit);
      const old = snapshot.value;
      if (old?.project.id === id) {
        loadId++;
        if (edit.add?.length || old.project.revision !== target.revision) await load(id);
        else {
          const chronicles = old.chronicles.filter((o) => !edit.remove?.includes(o.id));
          const duplicates =
            edit.remove || edit.assignments ? projectDuplicates(next, chronicles) : old.duplicates;
          accept(
            { project: next, chronicles, duplicates },
            Object.keys(edit).every((k) => ['groupBy', 'name', 'description'].includes(k))
          );
        }
      }
      void refresh();
      return true;
    } catch (e) {
      if ((e as { response?: { status: number } }).response?.status === 409) {
        const fresh = await projectService.analysis(id).catch(report);
        if (!fresh) return false;
        if (current.value?.id === id) accept(fresh);
        void refresh();
        if (
          await confirmDialog({
            title: messages.value.PROJECT_CONFLICT,
            message: t('projects.retryEdit', { name: fresh.project.name }),
            cancel: t('dialogs.cancel'),
            ok: t('projects.apply'),
          })
        ) {
          busy.value = false;
          return await save(edit, fresh.project);
        }
      } else report(e);
      return false;
    } finally {
      busy.value = false;
    }
  }
  return { save, report, refresh, load, forget, messages, busy };
}
