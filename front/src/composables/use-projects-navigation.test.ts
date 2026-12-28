import { reactive, ref } from 'vue';
import { emptyProject } from '@actograph/core';
import { snapshot } from './use-projects/data';
import { useProjects } from './use-projects';

const route = ref({ name: 'project_compare' });
const push = jest.fn(
  async (to: { name: string }) => void (route.value = { name: to.name })
);
const sharedState = reactive<{
  currentObservation?: { id: number };
  loading: boolean;
  readOnlyObservation?: unknown;
}>({
  loading: false,
});
const methods = {
  loadObservation: jest.fn(
    async (id: number) => void (sharedState.currentObservation = { id })
  ),
  closeObservation: jest.fn(async () => {
    sharedState.currentObservation = undefined;
    return true;
  }),
};
const openFromProject = jest.fn();
const analysis = jest.fn();

// Outside a component, `inject` only warns.
jest.mock('vue', () => ({ ...jest.requireActual('vue'), inject: () => null }));
jest.mock('vue-router', () => ({
  useRouter: () => ({ currentRoute: route, push, replace: push }),
}));
jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key, locale: ref('fr') }),
}));
jest.mock('quasar', () => ({ Notify: { create: jest.fn() } }));
jest.mock('src/platform/runtime', () => ({ isWeb: false }));
jest.mock('@services/projects/index.service', () => ({
  projectService: {
    analysis: (...args: unknown[]) => analysis(...args),
    list: jest.fn(async () => []),
  },
}));
jest.mock('@services/projects/save', () => ({ saveFile: jest.fn() }));
jest.mock('src/utils/observation-meta-update', () => ({
  observationGraphMetaPersistQueue: { whenIdle: jest.fn() },
}));
jest.mock('src/utils/observation-mutation-guard', () => ({
  deletingObservationIds: new Set(),
  externalChangeRevision: { value: 0 },
  observationDeletionRevision: { value: 0 },
  waitForObservationTasks: jest.fn(),
}));
jest.mock('./use-observation', () => ({
  useObservation: () => ({
    sharedState,
    methods,
    readings: { methods: { settleReadings: jest.fn() } },
  }),
}));
jest.mock('./use-chronicle-navigation', () => ({
  useChronicleNavigation: () => ({ openFromProject }),
}));
jest.mock('./use-window-sync', () => ({
  useWindowSync: () => ({ isPopupWindow: false, isOwner: true }),
}));
jest.mock('./use-leave-recording', () => ({
  useLeaveRecording: () => ({ leaveRecording: async () => true }),
}));
jest.mock('./use-popout', () => ({
  usePopout: () => ({ requestClose: jest.fn() }),
}));
jest.mock('./use-mini-graph', () => ({
  useMiniGraph: () => ({ requested: ref(false) }),
}));
jest.mock('./use-app-resume', () => ({ useAppResume: jest.fn() }));

const project = { ...emptyProject('P'), id: 3, revision: 'r', updatedAt: '' };
beforeEach(() => {
  jest.clearAllMocks();
  sharedState.currentObservation = undefined;
  route.value = { name: 'project_compare' };
  snapshot.value = { project, chronicles: [], duplicates: [] } as never;
  analysis.mockResolvedValue({ project, chronicles: [], duplicates: [] });
});

it('opens a project on the Comparison page', async () => {
  await useProjects().open(3);
  expect(push).toHaveBeenLastCalledWith({ name: 'project_compare' });
});

it('lists the pages in the order of the menu', () => {
  expect(useProjects().steps.value.map((s) => s.key)).toEqual([
    'project_compare',
    'project_groups',
    'project_statistics',
    'project_protocol',
  ]);
});

it('names the pages after what the project does', () => {
  const menu = (change: object) => {
    // What an earlier test loaded.
    useProjects().forget();
    snapshot.value = {
      project: { ...project, ...change },
      chronicles: [],
      duplicates: [],
    } as never;
    return useProjects().steps.value.map((s) => s.label);
  };
  const others = ['projects.statistics', 'compare.words'];
  expect(menu({ ungrouped: 'none' })).toEqual([
    'compare.navNone',
    'projects.chronicles',
    ...others,
  ]);
  expect(useProjects().steps.value[0].short).toBe('compare.navNoneShort');
  for (const change of [
    { ungrouped: 'duo' },
    {
      groupBy: 'avant',
      criteria: [{ id: 'avant', name: 'A', values: [] }],
    },
  ]) {
    expect(menu(change)).toEqual(['compare.nav', 'compare.arrange', ...others]);
    expect(useProjects().steps.value[0].short).toBe('compare.nav');
  }
});

it.each([
  ['project_compare', 'user_analyse'],
  ['project_statistics', 'user_statistics'],
  ['project_protocol', 'user_protocol'],
  ['project_groups', undefined],
])(
  'a chronicle opened from %s opens on %s, and the way back leads to that page',
  async (page, shown) => {
    const p = useProjects();
    route.value = { name: page };
    await p.openChronicle(7);
    expect(openFromProject).toHaveBeenLastCalledWith(shown);
    // The chronicle shows its own page: the way back does not follow it.
    route.value = { name: 'user_analyse' };
    await p.back();
    expect(push).toHaveBeenLastCalledWith({ name: page });
  }
);

it('the arrows keep the page of the chronicle', async () => {
  const p = useProjects();
  route.value = { name: 'project_compare' };
  await p.openChronicle(7);
  route.value = { name: 'user_statistics' };
  await p.openChronicle(8, 'user_statistics');
  expect(openFromProject).toHaveBeenLastCalledWith('user_statistics');
  await p.back();
  expect(push).toHaveBeenLastCalledWith({ name: 'project_compare' });
});

it('without a known origin, the way back pairs the pages', async () => {
  const p = useProjects();
  sharedState.currentObservation = { id: 7 };
  route.value = { name: 'user_protocol' };
  await p.back();
  expect(push).toHaveBeenLastCalledWith({ name: 'project_protocol' });
});
