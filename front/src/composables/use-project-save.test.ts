import { ref } from 'vue';
import { Notify } from 'quasar';
import { projectService } from '@services/projects/index.service';
import { emptyProject, type Project, type ProjectEdit } from '@actograph/core';
import { confirmDialog } from 'src/utils/dialog-promise';
import { busy, snapshot, useProjectData } from './use-projects/data';

jest.mock('@services/projects/index.service', () => ({
  projectService: { update: jest.fn(), analysis: jest.fn(), list: jest.fn() },
}));
jest.mock('quasar', () => ({ Notify: { create: jest.fn() } }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: ref('fr') }) }));
jest.mock('src/utils/dialog-promise', () => ({ confirmDialog: jest.fn() }));
jest.mock('src/platform/runtime', () => ({ isWeb: false }));

const service = projectService as unknown as Record<'update' | 'analysis' | 'list', jest.Mock>;
const flush = () => new Promise((resolve) => setTimeout(resolve));
const project = (revision: string, name = 'P') => ({ id: 1, name, revision, members: [] });

beforeEach(() => {
  jest.resetAllMocks();
  service.list.mockResolvedValue([]);
  snapshot.value = { project: project('r0'), chronicles: [], duplicates: [] } as never;
});

it('ignores a late project response after the user chose a chronicle', async () => {
  const { load } = useProjectData();
  service.analysis.mockResolvedValue({ project: project('r1'), chronicles: [], duplicates: [] });
  let wanted = true;
  const pending = load(1, () => wanted);
  wanted = false;
  expect(await pending).toBe(false);
  expect(snapshot.value?.project.revision).toBe('r0');
});

it('queues two quick edits: the second starts from the revision the first produced', async () => {
  let release!: () => void;
  service.update
    .mockImplementationOnce(
      (p: { revision: string }, edit: { name: string }) =>
        new Promise((resolve) => (release = () => resolve(project(p.revision + '1', edit.name))))
    )
    .mockImplementationOnce(async (p: { revision: string }, edit: { name: string }) =>
      project(p.revision + '2', edit.name)
    );
  const { save } = useProjectData();
  const first = save({ name: 'a' });
  const second = save({ name: 'b' });
  await flush();
  expect(busy.value).toBe(true);
  expect(service.update).toHaveBeenCalledTimes(1);
  release();
  expect(await first).toBe(true);
  expect(await second).toBe(true);
  expect(service.update.mock.calls.map((c) => c[0].revision)).toEqual(['r0', 'r01']);
  expect(snapshot.value?.project.name).toBe('b');
  expect(busy.value).toBe(false);
});

it('keeps both settings when checkboxes change before the first save finishes', async () => {
  const initial = { ...emptyProject('P'), ...project('r0'), updatedAt: '' };
  snapshot.value = { project: initial, chronicles: [], duplicates: [] };
  service.update.mockImplementation(async (p: Project, edit: ProjectEdit) => ({
    ...p,
    ...edit,
    revision: p.revision + '1',
  }));
  const { save } = useProjectData();
  const first = save(({ settings }) => ({ settings: { ...settings, includePauses: false } }));
  const second = save(({ settings }) => ({ settings: { ...settings, includeSessionGaps: false } }));
  expect(await Promise.all([first, second])).toEqual([true, true]);
  expect(snapshot.value.project.settings).toEqual({ includePauses: false, includeSessionGaps: false });
});

it('reapplies a display change to the server settings after a confirmed conflict', async () => {
  const initial = { ...emptyProject('P'), ...project('r0'), updatedAt: '' };
  snapshot.value = { project: initial, chronicles: [], duplicates: [] };
  const latest = { ...initial, revision: 'r1', display: { ...initial.display, height: 45 } };
  service.analysis.mockResolvedValue({ project: latest, chronicles: [], duplicates: [] });
  service.update.mockRejectedValueOnce({ response: { status: 409 } })
    .mockImplementationOnce(async (p: Project, edit: ProjectEdit) => ({ ...p, ...edit, revision: 'r2' }));
  (confirmDialog as jest.Mock).mockResolvedValue(true);
  const { save } = useProjectData();
  expect(await save(({ display }) => ({ display: { ...display, base: 'clock' } }))).toBe(true);
  expect(snapshot.value.project.display).toMatchObject({ height: 45, base: 'clock' });
});

it('drops an edit queued for a project that is no longer the open one', async () => {
  let release!: () => void;
  service.update.mockImplementationOnce(
    () => new Promise((resolve) => (release = () => resolve(project('r01', 'a'))))
  );
  const { save } = useProjectData();
  const first = save({ name: 'a' });
  const second = save({ name: 'b' });
  await flush();
  snapshot.value = { project: { ...project('x'), id: 2 }, chronicles: [], duplicates: [] } as never;
  release();
  await first;
  expect(await second).toBe(false);
  expect(service.update).toHaveBeenCalledTimes(1);
});

describe('error messages', () => {
  const shown = () => (Notify.create as jest.Mock).mock.calls.at(-1)?.[0].message as string;
  const fail = (status: number, data: object | string) => useProjectData().report({ response: { status, data } });

  it('names the chronicle that cannot be exported', () => {
    fail(400, { message: 'PROJECT_EXPORT_CHRONICLE', chronicle: 'Séance du lundi' });
    expect(shown()).toContain('Séance du lundi');
  });
  it('reads the same message when an export answers with text', () => {
    fail(400, JSON.stringify({ message: 'PROJECT_EXPORT_CHRONICLE', chronicle: 'Séance du lundi' }) as never);
    expect(shown()).toContain('Séance du lundi');
  });
  it('says an import is already running, and that a file is too large', () => {
    fail(429, { message: 'PROJECT_IMPORT_BUSY' });
    expect(shown()).toContain('import');
    fail(413, {});
    expect(shown()).toBe('projects.tooLarge');
  });
  it('says there are too many readings', () => {
    fail(400, { message: 'PROJECT_TOO_MANY_READINGS' });
    expect(shown()).toContain('300 000');
  });
});
