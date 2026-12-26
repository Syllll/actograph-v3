import { ref } from 'vue';
import { Notify } from 'quasar';
import { projectService } from '@services/projects/index.service';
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
