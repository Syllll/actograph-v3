import { computed, shallowRef, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Notify } from 'quasar';
import {
  compareProject,
  projectErrorMessage,
  projectFileMaxBytes,
  projectMessages,
  projectName,
  projectRows,
  projectDuplicates,
  type Project,
  type ProjectEdit,
  type ProjectNode,
} from '@actograph/core';
import { projectService, type Summary, type Snapshot } from '@services/projects/index.service';
import { confirmDialog } from 'src/utils/dialog-promise';
import { isWeb } from 'src/platform/runtime';

export const summaries = shallowRef<Summary[]>([]);
export const snapshot = shallowRef<Snapshot>();
export const current = computed(() => snapshot.value?.project);
export const projectsOf = (id: number) => summaries.value.filter((p) => p.observationIds.includes(id));
export const busy = ref(false);
/** The question about chronicles observed at the same time. */
export const sameTimeOpen = ref(false);
/** The note about different colours was hidden, until the project is closed. */
export const colorNoteHidden = ref(false);
let loadId = 0,
  listId = 0;
export function reset() {
  loadId++;
  listId++;
  snapshot.value = undefined;
  prepared.value = undefined;
  summaries.value = [];
  sameTimeOpen.value = false;
  colorNoteHidden.value = false;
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
export const unreadable = computed(() => new Set(snapshot.value?.unreadable ?? []));
/** Questions about the names that wait on the page of the observables. */
export const pending = computed(() => {
  const protocol = analysis.value?.protocol;
  return protocol ? [...protocol.matches, ...protocol.pending] : [];
});

/**
 * Name of a protocol line. Two lines of one category sharing a name (after a
 * separation) get the chronicles they come from, without what all chronicles share.
 */
export function nodeTitle(n: ProjectNode) {
  const linked = n.link && n.link !== 'apart';
  const twin = view.value.protocol.nodes.some(
    (x) =>
      x.key !== n.key &&
      x.category === n.category &&
      (!x.link || x.link === 'apart') &&
      projectName(x.name) === projectName(n.name)
  );
  if (linked || !twin) return n.name;
  const rows = view.value.rows.filter((o) => !o.secondOf);
  const own = new Set(n.sources.map((s) => s.observationId));
  const parts = rows.map((o) => o.source.name.split(', '));
  let skip = 0;
  while (
    parts.length > 1 &&
    parts.every((x) => x.length > skip + 1 && x[skip] === parts[0][skip])
  )
    skip++;
  const names = rows
    .filter((o) => own.has(o.observationId))
    .map((o) => o.source.name.split(', ').slice(skip).join(', '));
  const shown = names.length > 2 ? names.slice(0, 2).join(', ') + ' +' + (names.length - 2) : names.join(', ');
  return shown ? `${n.name} (${shown})` : n.name;
}

/** "10 chronicles, 1 of which is not counted in the statistics": the total includes the second codings. */
export function chronicleCount(t: (key: string, n: number) => string, item: Pick<Summary, 'id' | 'observationIds' | 'secondCodings'>) {
  const seconds =
    current.value?.id === item.id ? current.value.members.filter((m) => m.secondOf).length : item.secondCodings;
  const count = t('projects.count', item.observationIds.length);
  return seconds ? count + ', ' + t('projects.secondCodings', seconds) : count;
}

/** Short confirmation, as for the other quiet actions of the application. */
export const notice = (message: string) => Notify.create({ type: 'positive', message, timeout: 2000 });
/** Saves wait for each other: the next one starts from the revision the last one produced. */
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;
// The API replaces whole settings, display and member values. Build these edits
// from the latest revision when dequeued, including after a confirmed retry.
type QueuedEdit = ProjectEdit | ((latest: Project) => ProjectEdit);

export function useProjectData() {
  const { t, locale } = useI18n();
  const messages = computed(() => projectMessages[locale.value === 'fr' ? 'fr' : 'en']);
  function report(e: unknown) {
    const err = e as {
      response?: { status: number; data?: unknown };
      message?: string;
      chronicle?: string;
    };
    // An export is read as text, so its error body arrives as a JSON string.
    let body = err.response?.data;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        body = undefined;
      }
    }
    const data = (body ?? {}) as { message?: string; code?: string; chronicle?: string };
    if (data.code === 'OBSERVATION_QUOTA_EXCEEDED') return;
    const code = err.response?.status === 413 ? 'PROJECT_TOO_LARGE' : data.message ?? err.message;
    const text =
      code === 'PROJECT_TOO_LARGE'
        ? t('projects.tooLarge', { size: projectFileMaxBytes(isWeb) / 1024 / 1024 })
        : projectErrorMessage(
            { code: code as keyof typeof messages.value, chronicle: data.chronicle ?? err.chronicle },
            locale.value === 'fr' ? 'fr' : 'en'
          );
    Notify.create({ type: 'negative', message: text || t('projects.failed') });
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
  async function load(id: number, stillWanted = () => true) {
    const seq = ++loadId;
    try {
      const data = await projectService.analysis(id);
      if (seq !== loadId || !stillWanted()) return false;
      if (id !== current.value?.id) colorNoteHidden.value = false;
      accept(data);
      return true;
    } catch (e) {
      if (seq === loadId && stillWanted()) report(e);
      return false;
    }
  }
  function forget() {
    loadId++;
    snapshot.value = undefined;
    prepared.value = undefined;
    colorNoteHidden.value = false;
  }
  async function save(edit: QueuedEdit, target?: Project): Promise<boolean> {
    const id = target?.id ?? current.value?.id;
    // A project read before this save was queued is as fresh as the screen was.
    const fresh = target && target.revision === current.value?.revision;
    waiting++;
    busy.value = true;
    const run = queue.then(() => persist(edit, fresh ? undefined : target, id));
    queue = run.catch(() => undefined);
    try {
      return await run;
    } finally {
      if (!--waiting) busy.value = false;
    }
  }
  async function persist(request: QueuedEdit, given: Project | undefined, intended?: number): Promise<boolean> {
    const target = given ?? (current.value?.id === intended ? current.value : undefined);
    if (!target) return false;
    const id = target.id;
    try {
      const edit = typeof request === 'function' ? request(target) : request;
      const next = await projectService.update(target, edit);
      const old = snapshot.value;
      if (old?.project.id === id) {
        loadId++;
        if (edit.add?.length || old.project.revision !== target.revision) await load(id);
        else {
          const chronicles = old.chronicles.filter((o) => !edit.remove?.includes(o.id));
          const duplicates =
            edit.remove || edit.assignments || edit.session || edit.separate || edit.separated
              ? projectDuplicates(next, chronicles)
              : old.duplicates;
          accept(
            {
              project: next,
              chronicles,
              duplicates,
              unreadable: old.unreadable?.filter((id) => !edit.remove?.includes(id)),
            },
            Object.keys(edit).every((k) => ['groupBy', 'name', 'description'].includes(k))
          );
        }
      }
      // A removed reference leaves its place to another coding of its session. The page
      // of the groups sends the assignments too, and says it itself.
      for (const id of (!edit.assignments && edit.remove) || []) {
        const heir = next.members.find(
          (m) =>
            !m.secondOf &&
            target.members.some((x) => x.observationId === m.observationId && x.secondOf === id)
        );
        const name = old?.chronicles.find((o) => o.id === heir?.observationId)?.name;
        if (name) notice(t('projects.newReference', { name }));
      }
      void refresh();
      return true;
    } catch (e) {
      if ((e as { response?: { status: number } }).response?.status === 409) {
        const latest = await projectService.analysis(id).catch(report);
        if (!latest) return false;
        if (current.value?.id === id) accept(latest);
        void refresh();
        if (
          await confirmDialog({
            title: t('projects.conflictTitle'),
            message: t('projects.retryEdit', { name: latest.project.name }),
            cancel: t('dialogs.cancel'),
            ok: t('projects.apply'),
          })
        )
          return await persist(request, latest.project, id);
      } else report(e);
      return false;
    }
  }
  return { save, report, refresh, load, forget, messages, busy };
}
