/** @jest-environment jsdom */
import { ObservationModeEnum, type IObservation } from '@services/observations/interface';
import type { WindowSyncMessage } from '../composables/use-window-sync';
import { CHRONOMETER_T0 } from './chronometer.constants';
import { openMiniGraphWindow } from './mini-graph-window';
import { loadPreferences, savePreferences } from './preferences.utils';
import { panelGone } from './panel-window';

jest.mock('src/platform/runtime', () => ({ isWeb: true }));
jest.mock('src/platform/web-session', () => ({ getWebSessionId: () => mockSession }));
jest.mock('quasar', () => ({ Notify: { create: (message: unknown) => mockNotify(message) } }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, d: String }) }));
jest.mock('@services/observations/index.service', () => ({
  observationService: { findOne: () => Promise.resolve({ ...mockObservation }), update: jest.fn() },
}));
jest.mock('@services/observations/protocol.service', () => ({
  protocolService: { findOneFromObservationId: async () => ({ id: 2, _items: [] }) },
}));
jest.mock('@services/observations/reading.service', () => ({
  readingService: {
    findWithPagination: async () => ({ results: [], count: 0 }),
    createMany: (data: unknown) => mockCreate(data),
  },
}));

let mockSession: string | null;
let mockObservation: IObservation;
const mockCreate = jest.fn();
const mockNotify = jest.fn();
class Channel {
  static all = new Set<Channel>();
  onmessage: ((event: { data: WindowSyncMessage }) => void) | null = null;
  constructor(readonly name: string) { Channel.all.add(this); }
  close() { Channel.all.delete(this); }
  postMessage = jest.fn((data: WindowSyncMessage) => {
    Channel.all.forEach((other) => {
      if (other !== this && other.name === this.name) {
        void Promise.resolve().then(() => other.onmessage?.({ data }));
      }
    });
  });
}
const heldLocks = new Set<string>();
const request = jest.fn(async (name: string, _options: object, callback: (lock: object | null) => Promise<void>) => {
  if (heldLocks.has(name)) return callback(null);
  heldLocks.add(name);
  try { await callback({}); } finally { heldLocks.delete(name); }
});

function createTab(popup = false) {
  window.history.replaceState(null, '', popup ? '#/popup/buttons' : '#/userspace');
  const init = () => {
    const { useObservation } = jest.requireActual<typeof import('../composables/use-observation')>('../composables/use-observation');
    const { useWindowSync } = jest.requireActual<typeof import('../composables/use-window-sync')>('../composables/use-window-sync');
    const { usePopout } = jest.requireActual<typeof import('../composables/use-popout')>('../composables/use-popout');
    return { observation: useObservation(), sync: useWindowSync(), popout: usePopout() };
  };
  let tab!: ReturnType<typeof init>;
  jest.isolateModules(() => { tab = init(); });
  return tab;
}

const flushMessages = async () => {
  // Vue flushes and mock transport each use a microtask.
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  localStorage.clear();
  heldLocks.clear();
  let nextId = 0;
  mockCreate.mockImplementation(async ({ readings }) =>
    readings.map((reading: object) => ({ ...reading, id: ++nextId })));
  Channel.all.clear();
  mockSession = 'one-session';
  mockObservation = { id: 1, name: 'Chronique', mode: ObservationModeEnum.Chronometer } as IObservation;
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  Object.defineProperty(window, 'BroadcastChannel', { configurable: true, value: Channel });
  Object.defineProperty(window, 'opener', { configurable: true, value: { closed: false } });
  let sequence = 0;
  Object.defineProperty(window.crypto, 'randomUUID', {
    configurable: true, value: () => `d578f272-aaaa-4000-8000-${String(++sequence).padStart(12, '0')}`,
  });
});

afterEach(async () => {
  window.dispatchEvent(new Event('actograph:logout'));
  await flushMessages();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('keeps the second main tab outside the live model and lets it retry after release', async () => {
  mockObservation.meta = { entryMode: 'manual' };
  const first = createTab();
  const second = createTab();
  await first.observation.methods.loadObservation(1);
  expect(request).toHaveBeenCalledWith('actograph-owner-1', { ifAvailable: true }, expect.any(Function));
  expect(first.observation.readings.sharedState.currentReadings).toHaveLength(1);
  await second.observation.methods.loadObservation(1);
  expect(Channel.all.size).toBe(1);
  expect(second.sync.isOwner).toBe(false);
  expect(second.observation.sharedState.currentObservation).toBeNull();
  expect(second.observation.sharedState.readOnlyObservation?.id).toBe(1);
  expect(second.observation.readings.sharedState.currentReadings).toEqual([]);
  second.observation.timerMethods.startTimer();
  expect(second.observation.sharedState.isPlaying).toBe(false);
  expect(() => second.observation.readings.methods.addReading()).toThrow('Read-only');
  await expect(second.observation.methods.updateObservation(1, {})).rejects.toThrow('Read-only');
  await expect(second.observation.protocol.methods.createDefaultTemplate()).rejects.toThrow('Read-only');
  await second.observation.readings.methods.synchronizeReadings();
  expect(mockCreate).toHaveBeenCalledTimes(1);
  await first.observation.methods.closeObservation();
  await second.observation.methods.loadObservation(1);
  expect(second.observation.sharedState.readOnlyObservation).toBeNull();
  expect(second.sync.isOwner).toBe(true);
  expect(request).toHaveBeenLastCalledWith('actograph-owner-1', { signal: expect.any(AbortSignal) }, expect.any(Function));
  window.dispatchEvent(new Event('actograph:logout'));
  await flushMessages();
  expect(heldLocks.size).toBe(0);
  expect(Channel.all.size).toBe(0);
});

it('fails closed without Web Locks and releases a stale grant on close', async () => {
  const tab = createTab();
  const loading = tab.observation.methods.loadObservation(1);
  await Promise.resolve();
  tab.observation.methods.closeObservation();
  await loading;
  expect(heldLocks.size).toBe(0);
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  await tab.observation.methods.loadObservation(1);
  expect(tab.sync.isOwner).toBe(false);
  expect(tab.observation.sharedState.readOnlyObservation?.name).toBe('Chronique');
  expect(Channel.all.size).toBe(0);
});

it.each([ObservationModeEnum.Chronometer, ObservationModeEnum.Calendar])(
  'timestamps the real button click after 20 minutes without a timer tick (%s)', async (mode) => {
    mockObservation.mode = mode;
    const owner = createTab();
    const buttons = createTab(true);
    await owner.observation.methods.loadObservation(1);
    owner.observation.timerMethods.startTimer();
    await buttons.observation.methods.loadObservation(1);
    buttons.sync.setObservationId(1, owner.sync.ownerId.value!);
    expect(buttons.sync.canEdit(1)).toBe(false);
    const [mainChannel] = Channel.all;
    mainChannel.postMessage({ type: 'hydrate:complete', obsId: 1, senderId: 'owner', payload: buttons.sync.senderId });
    await flushMessages();
    expect(buttons.sync.canEdit(1)).toBe(false);
    buttons.sync.broadcast('hydrate:request');
    await flushMessages();
    expect(buttons.sync.canEdit(1)).toBe(true);
    expect(buttons.observation.sharedState.isPlaying).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    const start = Date.now();
    const delta = 20 * 60 * 1000 + 51;
    jest.setSystemTime(start + delta);
    const captured = buttons.observation.readings.methods.addReading({
      name: 'A', currentDate: new Date(start), elapsedTime: 0,
    });
    const expected = (mode === ObservationModeEnum.Calendar ? start : +CHRONOMETER_T0) + delta;
    expect(Math.abs(+captured.dateTime - expected)).toBeLessThan(100);
    await flushMessages();
    expect(owner.observation.readings.sharedState.currentReadings.at(-1)?.name).toBe('A');
    expect(mockCreate).toHaveBeenCalledTimes(2);
    buttons.observation.timerMethods.pauseTimer();
    await flushMessages();
    expect(owner.observation.sharedState.isPlaying).toBe(false);
    await owner.observation.methods.closeObservation();
    await flushMessages();
    expect(buttons.sync.canEdit(1)).toBe(false);
  }
);

it('preserves explicit dates and video time while protecting the session boundary', async () => {
  mockObservation.videoPath = 'webfile://test/video.mp4';
  const { observation, sync } = createTab();
  await observation.methods.loadObservation(1);
  observation.timerMethods.startTimer();
  jest.setSystemTime(Date.now() + 600000);
  const video = observation.readings.methods.addReading({ elapsedTime: 2 });
  expect(+video.dateTime).toBe(+CHRONOMETER_T0 + 2000);
  const explicit = new Date(+CHRONOMETER_T0 + 100);
  expect(observation.readings.methods.addReading({ dateTime: explicit }).dateTime).toEqual(explicit);
  mockSession = null;
  expect(sync.canEdit(1)).toBe(false);
  await observation.readings.methods.synchronizeReadings();
  expect(mockCreate).not.toHaveBeenCalled();
});

it('prefers a live window to heartbeats for ten minutes and reattaches within two seconds of closure', async () => {
  const { observation, popout } = createTab();
  await observation.methods.loadObservation(1);
  const panel = { closed: false, close: jest.fn() };
  popout.markOpened('buttons', panel as unknown as Window);
  const [channel] = Channel.all;
  channel.onmessage?.({ data: { type: 'popout:opened', obsId: 1, senderId: 'buttons', payload: { component: 'buttons' } } });
  jest.advanceTimersByTime(600000);
  expect(popout.sharedState.buttons).toBe(true);
  panel.closed = true;
  jest.advanceTimersByTime(2000);
  expect(popout.sharedState.buttons).toBe(false);
  expect(panelGone(null, Date.now() - 149999, 6000)).toBe(false);
  expect(panelGone(null, Date.now() - 150001, 6000)).toBe(true);
});

it('opens the mini graph as a tab by default and preserves a saved window preference', () => {
  const popup = { closed: false, close: jest.fn() };
  const open = jest.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  const options = { snapshot: () => null, onDetached: jest.fn(), onAttached: jest.fn(), onFailure: jest.fn() };
  openMiniGraphWindow(options);
  expect(open).toHaveBeenCalledWith(expect.stringContaining('#/popup/mini-graph'), expect.any(String));
  const [channel] = Channel.all;
  channel.onmessage?.({ data: { type: 'ready' } as unknown as WindowSyncMessage });
  jest.advanceTimersByTime(600000);
  expect(options.onAttached).not.toHaveBeenCalled();
  popup.closed = true;
  jest.advanceTimersByTime(1000);
  expect(options.onAttached).toHaveBeenCalledTimes(1);
  savePreferences({ ...loadPreferences(), panelTarget: 'window' });
  savePreferences({ locale: 'en-US', darkMode: true });
  const bridge = openMiniGraphWindow(options);
  expect(open).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), expect.stringContaining('width=800'));
  bridge?.close();
});

it('notifies the owner and buttons of hidden video and clears the warning on reattachment', async () => {
  const owner = createTab();
  await owner.observation.methods.loadObservation(1);
  const clients = [createTab(true), createTab(true)];
  for (const tab of clients) {
    await tab.observation.methods.loadObservation(1);
    tab.sync.setObservationId(1, owner.sync.ownerId.value!);
    tab.sync.broadcast('hydrate:request');
    await flushMessages();
  }
  const [video, buttons] = clients;
  jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  video.popout.heartbeat('video');
  await flushMessages();
  expect(owner.popout.sharedState.videoHidden).toBe(true);
  expect(buttons.popout.sharedState.videoHidden).toBe(true);
  video.popout.markClosed('video');
  await flushMessages();
  expect(owner.popout.sharedState.videoHidden).toBe(false);
  expect(buttons.popout.sharedState.videoHidden).toBe(false);
});

it('starts saving local clicks without waiting for a timer and holds the lock through controlled closure', async () => {
  const { observation, sync } = createTab();
  await observation.methods.loadObservation(1);
  let release!: () => void;
  mockCreate.mockImplementationOnce(({ readings }) => new Promise(resolve => {
    release = () => resolve([{ ...readings[0], id: 8 }]);
  }));
  observation.readings.methods.addReading({ name: 'Dernier clic' });
  await flushMessages();
  expect(mockCreate).toHaveBeenCalledTimes(1);
  const close = observation.methods.closeObservation();
  await flushMessages();
  expect(sync.isOwner).toBe(true);
  expect(heldLocks.has('actograph-owner-1')).toBe(true);
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
  release();
  await expect(close).resolves.toBe(true);
  expect(sync.isOwner).toBe(false);
  expect(heldLocks.size).toBe(0);
});

it('warns before leaving the page only while a session is open, paused or not', async () => {
  const { observation } = createTab();
  await observation.methods.loadObservation(1);
  const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  expect(leaves()).toBe(true);
  Object.assign(observation.sharedState, { isPlaying: true, startTime: 1 });
  expect(leaves()).toBe(false);
  observation.sharedState.isPlaying = false;
  expect(leaves()).toBe(false);
  observation.sharedState.startTime = null;
  expect(leaves()).toBe(true);
});

it('warns and preserves the model and lock when saving fails during a switch', async () => {
  const { observation, sync } = createTab();
  await observation.methods.loadObservation(1);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockCreate.mockRejectedValue(new Error('Offline'));
  observation.readings.methods.addReading({ name: 'À conserver' });
  const changing = observation.methods.loadObservation(2);
  await jest.advanceTimersByTimeAsync(3100);
  await changing;
  expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ type: 'negative' }));
  expect(sync.isOwner).toBe(true);
  expect(heldLocks.has('actograph-owner-1')).toBe(true);
  expect(observation.readings.sharedState.currentReadings[0]?.name).toBe('À conserver');
});

it('recovers the mini graph when an open tab never sends its first ready message', () => {
  const panel = { closed: false, close: jest.fn() };
  jest.spyOn(window, 'open').mockReturnValue(panel as unknown as Window);
  const options = { snapshot: () => null, onDetached: jest.fn(), onAttached: jest.fn(), onFailure: jest.fn() };
  openMiniGraphWindow(options);
  jest.advanceTimersByTime(21000);
  expect(panel.close).toHaveBeenCalledTimes(1);
  expect(options.onAttached).toHaveBeenCalledTimes(1);
  expect(options.onDetached).not.toHaveBeenCalled();
  expect(options.onFailure).toHaveBeenCalledTimes(1);
  expect(Channel.all.size).toBe(0);
});
