/** @jest-environment jsdom */
import { reactive } from 'vue';
import {
  externalChangeRevision,
  isObservationMutationBlocked,
  staleObservationIds,
} from 'src/utils/observation-mutation-guard';
import { MCP_POLL_INTERVAL_MS, useMcpActivity } from './use-mcp-activity';

const mockApi = {
  settings: jest.fn(),
  activity: jest.fn(),
  undo: jest.fn(),
  visit: jest.fn(),
  launch: jest.fn(),
};
const mockNotify = jest.fn();
const mockPush = jest.fn().mockResolvedValue(undefined);
const mockObservation = {
  sharedState: reactive({ currentObservation: { id: 7 } as { id: number } | null }),
  methods: { reloadStaleObservation: jest.fn(), closeObservation: jest.fn() },
};
const mockBroadcast = jest.fn();
const mockHandlers: Record<string, (payload?: any) => void> = {};
const mockWindowSync = {
  isPopupWindow: false,
  isOwner: true,
  broadcast: mockBroadcast,
  on: (type: string, handler: (payload?: any) => void) => { mockHandlers[type] = handler; },
};

jest.mock('@services/mcp/index.service', () => ({ get mcpService() { return mockApi; } }));
jest.mock('quasar', () => ({ useQuasar: () => ({ notify: mockNotify }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('vue-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('./use-observation', () => ({ useObservation: () => mockObservation }));
const mockUsePopout = jest.fn();
jest.mock('./use-popout', () => ({
  usePopout: () => { mockUsePopout(); return { requestClose: jest.fn() }; },
}));
jest.mock('./use-window-sync', () => ({ useWindowSync: () => mockWindowSync }));

const activity = useMcpActivity();
const entry = (observationId: number, interventionId: number, values = {}) => ({
  observationId, interventionId, kind: 'modify', clientName: 'Claude', summary: 'x', at: 1,
  tool: 'edit_readings', confirmed: false, ...values,
});
const answer = (...items: ReturnType<typeof entry>[]) => mockApi.activity.mockResolvedValueOnce({
  items, lastId: items[items.length - 1]?.interventionId ?? 10,
});
const tick = (ms = MCP_POLL_INTERVAL_MS) => jest.advanceTimersByTimeAsync(ms);
const hide = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};
/** Fonction activée, point de départ du journal déjà lu. */
const startEnabled = async () => {
  mockApi.settings.mockResolvedValue({ enabled: true });
  await activity.start();
  await tick(0);
  mockApi.activity.mockClear();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  mockPush.mockResolvedValue(undefined);
  mockApi.activity.mockResolvedValue({ items: [], lastId: 10 });
  mockObservation.sharedState.currentObservation = { id: 7 };
  mockWindowSync.isPopupWindow = false;
  hide(false);
});
afterEach(() => {
  activity.stop();
  staleObservationIds.clear();
  jest.useRealTimers();
});

describe('polling', () => {
  it.each([
    ['off', () => mockApi.settings.mockResolvedValue({ enabled: false })],
    ['absent', () => mockApi.settings.mockRejectedValue({ response: { status: 404 } })],
  ])('never starts when the feature is %s', async (_, prepare) => {
    prepare();
    await activity.start();
    await tick(60_000);
    expect(mockApi.settings).toHaveBeenCalledTimes(1);
    expect(mockApi.activity).not.toHaveBeenCalled();
  });

  it('asks for a starting point, then only for what follows', async () => {
    mockApi.settings.mockResolvedValue({ enabled: true });
    await activity.start();
    await tick(0);
    expect(mockApi.activity.mock.calls).toEqual([[undefined]]);
    answer(entry(9, 12));
    await tick();
    await tick();
    expect(mockApi.activity.mock.calls).toEqual([[undefined], [10], [12]]);
  });

  it('pauses while hidden, resumes at once, and stops when turned off', async () => {
    await startEnabled();
    hide(true);
    await tick(60_000);
    expect(mockApi.activity).not.toHaveBeenCalled();
    hide(false);
    await tick(0);
    expect(mockApi.activity).toHaveBeenCalledTimes(1);
    activity.setEnabled(false);
    await tick(60_000);
    expect(mockApi.activity).toHaveBeenCalledTimes(1);
    activity.setEnabled(true);
    await tick(0);
    expect(mockApi.activity).toHaveBeenLastCalledWith(undefined);
  });

  it('follows what the user turns on and off in another tab', async () => {
    const otherTab = async (enabled: boolean) => {
      mockApi.settings.mockResolvedValue({ enabled });
      window.dispatchEvent(new StorageEvent('storage', { key: 'actograph_mcp_changed_at' }));
      await tick(0);
    };
    mockApi.settings.mockResolvedValue({ enabled: false });
    await activity.start();
    await otherTab(true);
    answer(entry(7, 11));
    await tick();
    expect(activity.state.notice?.observationId).toBe(7);

    await otherTab(false);
    mockApi.activity.mockClear();
    await tick(60_000);
    expect(mockApi.activity).not.toHaveBeenCalled();

    activity.stop();
    mockApi.settings.mockClear();
    await otherTab(true);
    expect(mockApi.settings).not.toHaveBeenCalled();
  });

  it('tells the other tabs only about a choice of the user', async () => {
    localStorage.clear();
    await startEnabled();
    activity.stop();
    expect(localStorage.length).toBe(0);
    activity.setEnabled(false);
    expect(localStorage.getItem('actograph_mcp_changed_at')).not.toBeNull();
  });

  it.each([null, { enabled: true, available: false }])('stays off on a server without the feature (%j)', async (answered) => {
    mockApi.settings.mockResolvedValue(answered);
    await activity.start();
    await tick(60_000);
    expect(mockApi.activity).not.toHaveBeenCalled();
  });

  it('survives a failed request', async () => {
    await startEnabled();
    mockApi.activity.mockRejectedValueOnce(new Error('offline'));
    await tick();
    answer(entry(7, 11));
    await tick();
    expect(activity.state.notice?.observationId).toBe(7);
  });
});

describe('projects', () => {
  it('refreshes the open project when the project cursor moves, without marking a chronicle', async () => {
    mockApi.settings.mockResolvedValue({ enabled: true });
    mockApi.activity.mockResolvedValueOnce({ items: [], lastId: 10, lastProjectId: 3 });
    await activity.start();
    await tick(0);
    const before = externalChangeRevision.value;
    mockApi.activity.mockResolvedValueOnce({ items: [], lastId: 10, lastProjectId: 3 });
    await tick();
    expect(externalChangeRevision.value).toBe(before);
    mockApi.activity.mockResolvedValueOnce({ items: [], lastId: 10, lastProjectId: 4 });
    await tick();
    expect(externalChangeRevision.value).toBe(before + 1);
    expect(staleObservationIds.size).toBe(0);
    expect(activity.state.notice).toBeNull();
  });
});

describe('open chronicle', () => {
  it('raises the blocking notice for the open chronicle only', async () => {
    await startEnabled();
    const revision = externalChangeRevision.value;
    answer(entry(9, 11));
    await tick();
    expect(activity.state.notice).toBeNull();
    expect(isObservationMutationBlocked(7)).toBe(false);
    expect(externalChangeRevision.value).toBe(revision + 1);
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'mcp.toast.modify' }));

    mockNotify.mockClear();
    answer(entry(7, 12));
    await tick();
    expect(activity.state.notice).toMatchObject({ observationId: 7, cause: 'assistant', deleted: false });
    expect(isObservationMutationBlocked(7)).toBe(true);
    expect(mockNotify).not.toHaveBeenCalled();
    expect(mockBroadcast).toHaveBeenLastCalledWith('state:stale', expect.objectContaining({ observationId: 7 }));
  });

  it('reloads on demand, without asking again for changes it includes', async () => {
    await startEnabled();
    answer(entry(7, 11));
    await tick();
    answer(entry(7, 12), entry(9, 13));
    await activity.reload();
    expect(mockObservation.methods.reloadStaleObservation).toHaveBeenCalledWith(7);
    expect(activity.state.notice).toBeNull();
    expect(isObservationMutationBlocked(7)).toBe(false);
    expect(mockBroadcast).toHaveBeenLastCalledWith('state:stale', null);
    expect(mockNotify).toHaveBeenCalledTimes(1);
    await tick();
    expect(mockApi.activity).toHaveBeenLastCalledWith(13);
    expect(activity.state.notice).toBeNull();
  });

  it('keeps the notice when reloading fails, and offers to close a missing chronicle', async () => {
    await startEnabled();
    answer(entry(7, 11));
    await tick();
    mockObservation.methods.reloadStaleObservation.mockRejectedValueOnce(new Error('offline'));
    await activity.reload();
    expect(activity.state.notice).toMatchObject({ failed: true, busy: false, deleted: false });
    mockObservation.methods.reloadStaleObservation.mockRejectedValueOnce({ response: { status: 404 } });
    await activity.reload();
    expect(activity.state.notice).toMatchObject({ failed: false, deleted: true });
    // Son contrôle périodique ne démarre pas à cause de nous.
    expect(mockUsePopout).not.toHaveBeenCalled();
    await activity.closeChronicle();
    expect(mockObservation.methods.closeObservation).toHaveBeenCalled();
    expect(activity.state.notice).toBeNull();
    expect(mockPush).toHaveBeenCalledWith({ name: 'user_home' });
  });

  it('undoes a confirmed deletion from the notice, then reloads', async () => {
    await startEnabled();
    answer(entry(7, 11, { kind: 'delete', confirmed: true }));
    await tick();
    expect(activity.state.notice).toMatchObject({ deleted: true, undoId: 11 });
    mockApi.undo.mockResolvedValue({ interventionId: 12, observationId: 7, state: 'active' });
    answer(entry(7, 12, { kind: 'undo', clientName: 'ActoGraph' }));
    await activity.undoNoticed();
    expect(mockApi.undo).toHaveBeenCalledWith(11, false);
    expect(mockObservation.methods.reloadStaleObservation).toHaveBeenCalledWith(7);
    expect(activity.state.notice).toBeNull();
  });

  it('forgets the notice once another chronicle is open', async () => {
    await startEnabled();
    answer(entry(7, 11));
    await tick();
    mockObservation.sharedState.currentObservation = { id: 8 };
    await tick(0);
    expect(activity.state.notice).toBeNull();
    expect(isObservationMutationBlocked(7)).toBe(false);
  });
});

it('offers to undo a confirmed action on another chronicle', async () => {
  await startEnabled();
  answer(entry(9, 11, { kind: 'delete', confirmed: true }));
  await tick();
  const { message, actions } = mockNotify.mock.calls[0][0];
  expect(message).toBe('mcp.toast.delete');
  mockApi.undo.mockResolvedValue({ interventionId: 12, observationId: 9, state: 'active', displayChangesReverted: true });
  actions[0].handler();
  await tick(0);
  expect(mockApi.undo).toHaveBeenCalledWith(11, false);
  expect(activity.state.notice).toBeNull();
  expect(mockNotify).toHaveBeenLastCalledWith(expect.objectContaining({
    message: 'mcp.history.undoneDisplay mcp.history.undoneElsewhere',
  }));
});

it('signals once an undo made in Preferences, even with the feature off', async () => {
  mockApi.undo.mockResolvedValue({ interventionId: 20, observationId: 7, state: 'active' });
  await activity.undo(11);
  expect(activity.state.notice).toMatchObject({ cause: 'undo', observationId: 7 });
  await activity.reload();
  expect(mockApi.activity).not.toHaveBeenCalled();
  await startEnabled();
  mockNotify.mockClear();
  answer(entry(7, 20, { kind: 'undo', clientName: 'ActoGraph' }));
  await tick();
  expect(activity.state.notice).toBeNull();
});

it('blocks a detached panel, then asks for the full state again', async () => {
  mockWindowSync.isPopupWindow = true;
  await activity.start();
  expect(mockApi.settings).not.toHaveBeenCalled();
  mockHandlers['state:stale']({ observationId: 7, cause: 'assistant', deleted: false });
  expect(activity.state.notice).toMatchObject({ observationId: 7, undoId: null });
  expect(isObservationMutationBlocked(7)).toBe(true);
  mockHandlers['state:stale'](null);
  expect(activity.state.notice).toBeNull();
  expect(isObservationMutationBlocked(7)).toBe(false);
  expect(mockBroadcast).toHaveBeenCalledWith('hydrate:request');
});
