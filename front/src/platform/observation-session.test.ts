/** @jest-environment jsdom */
import { effectScope, reactive } from 'vue';
import type { IObservation } from '@services/observations/interface';
import { bindWebSession, WEB_SESSION_KEY } from './web-session';
import { saveVideoPosition, useObservationSession } from './observation-session';

const observation = { id: 21, name: 'Private name', videoPath: 'Private file' } as IObservation;
const state = reactive({
  currentObservation: null as IObservation | null,
  readOnlyObservation: null as IObservation | null,
});
const home = jest.fn();
const seek = jest.fn();
const load = jest.fn(async (_id: number) => { state.currentObservation = observation; });
let scope = effectScope();

function open(page = 'user_analyse') {
  scope.stop();
  scope = effectScope();
  return scope.run(() => useObservationSession(page, state, load, home, seek))!;
}

function reload() {
  window.dispatchEvent(new Event('pagehide'));
  state.currentObservation = null; // useObservation releases its lock on pagehide
  scope.stop();
}

beforeEach(() => {
  localStorage.setItem(WEB_SESSION_KEY, 'A');
  localStorage.setItem('token', 'APP');
  bindWebSession('A');
  open('user_home');
  state.currentObservation = observation;
});

afterEach(() => {
  scope.stop();
  state.currentObservation = state.readOnlyObservation = null;
  sessionStorage.clear();
  localStorage.clear();
  jest.clearAllMocks();
});

it.each(['user_analyse', 'user_protocol', 'user_statistics', 'user_observation'])('restores %s via the guarded loader', async page => {
  reload();
  expect(sessionStorage.length).toBe(1);
  expect(JSON.parse(sessionStorage.getItem(sessionStorage.key(0)!)!)).toEqual({ sessionId: 'A', id: 21 });
  const result = open(page);
  expect(result.phase.value).toBe('loading');
  await Promise.resolve();
  expect(load).toHaveBeenCalledWith(21);
  expect(result.phase.value).toBe('ready');
  expect(state.currentObservation?.id).toBe(21);
});

it.each(['user_home', 'popup', 'mini_graph_popup'])('does not reopen on %s', page => {
  reload();
  open(page);
  expect(load).not.toHaveBeenCalled();
  expect(sessionStorage.length).toBe(0);
});

it('forgets a closed or deleted chronicle', () => {
  state.currentObservation = null;
  expect(sessionStorage.length).toBe(0);
  reload();
  open();
  expect(load).not.toHaveBeenCalled();
});

it('discards the previous marker when the session changes', () => {
  reload();
  localStorage.setItem(WEB_SESSION_KEY, 'B');
  bindWebSession('B');
  open();
  expect(load).not.toHaveBeenCalled();
  expect(sessionStorage.length).toBe(0);
});

it('clears the marker on logout', () => {
  bindWebSession(null);
  window.dispatchEvent(new Event('actograph:logout'));
  expect(sessionStorage.length).toBe(0);
});

it('discards inaccessible chronicles and leaves the graph', async () => {
  reload();
  load.mockRejectedValueOnce({ response: { status: 404 } });
  open();
  await Promise.resolve();
  expect(home).toHaveBeenCalled();
  expect(sessionStorage.length).toBe(0);
});

it('preserves the read-only dialog if the lock is held elsewhere', async () => {
  reload();
  load.mockImplementationOnce(async () => { state.readOnlyObservation = observation; });
  open();
  await Promise.resolve();
  expect(home).toHaveBeenCalled();
  expect(state.readOnlyObservation?.id).toBe(21);
  expect(state.currentObservation).toBeNull();
});

it('keeps the marker after a transient error so the user can retry', async () => {
  reload();
  load.mockRejectedValueOnce({ response: { status: 503 } });
  const result = open();
  await Promise.resolve();
  expect(result.phase.value).toBe('failed');
  expect(sessionStorage.length).toBe(1);
  expect(state.currentObservation).toBeNull();
  await result.restore();
  expect(result.phase.value).toBe('ready');
  expect(load).toHaveBeenCalledTimes(2);
});

it('restores only the numeric playhead after reacquiring the video chronicle', async () => {
  saveVideoPosition(21, 37.25);
  reload();
  expect(JSON.parse(sessionStorage.getItem(sessionStorage.key(0)!)!)).toEqual({
    sessionId: 'A', id: 21, videoSeconds: 37.25,
  });
  open('user_observation');
  expect(seek).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(seek).toHaveBeenCalledWith(37.25);
});

it('does not seek a video when another tab owns the chronicle', async () => {
  saveVideoPosition(21, 37.25);
  reload();
  load.mockImplementationOnce(async () => { state.readOnlyObservation = observation; });
  open('user_observation');
  await Promise.resolve();
  expect(seek).not.toHaveBeenCalled();
});

describe('interface de la chronique (Atelier)', () => {
  const redirect = jest.fn();
  const openWith = (page: string) => {
    scope.stop();
    scope = effectScope();
    return scope.run(() => useObservationSession(page, state, load, home, seek, redirect))!;
  };
  const withMeta = (meta: Record<string, unknown>) => ({ ...observation, mode: 'calendar', meta }) as IObservation;

  it.each(['user_analyse', 'user_protocol', 'user_statistics', 'user_observation'])(
    'type sans Atelier : %s est restaurée telle quelle', async (page) => {
      load.mockImplementationOnce(async () => { state.currentObservation = withMeta({ entryMode: 'manual' }); });
      reload();
      openWith(page);
      await Promise.resolve();
      expect(state.currentObservation?.id).toBe(21);
      expect(redirect).not.toHaveBeenCalled();
    });

  it("Parcours : une étape de l'interface complète rouvre l'Atelier ; l'Atelier est restauré", async () => {
    const parcours = { ...withMeta({ entryMode: 'manual', chronicleType: 'parcours' }), videoPath: null };
    load.mockImplementation(async () => { state.currentObservation = parcours; });
    reload();
    openWith('user_protocol');
    await Promise.resolve();
    expect(redirect).toHaveBeenCalledWith('user_atelier');
    redirect.mockClear();
    reload();
    openWith('user_atelier');
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(2);
    expect(redirect).not.toHaveBeenCalled();
    load.mockImplementation(async (_id: number) => { state.currentObservation = observation; });
  });

  it("type sans Atelier : l'Atelier restauré laisse place à la page habituelle", async () => {
    load.mockImplementationOnce(async () => { state.currentObservation = withMeta({ entryMode: 'manual' }); });
    reload();
    openWith('user_atelier');
    await Promise.resolve();
    expect(redirect).toHaveBeenCalledWith('user_observation');
  });
});
