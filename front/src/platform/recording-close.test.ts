/** @jest-environment jsdom */
import { effectScope, nextTick, reactive } from 'vue';
import { useRecordingClose } from './recording-close';

const mockState = reactive({ recording: false });
const mockLeave = jest.fn();
jest.mock('src/composables/use-leave-recording', () => ({
  useLeaveRecording: () => ({ isRecording: () => mockState.recording, leaveRecording: () => mockLeave() }),
}));

it('annonce la séance au processus principal et répond à sa question', async () => {
  const sent: unknown[][] = [];
  let ask!: () => Promise<void>;
  const unsubscribe = jest.fn();
  Object.assign(window, { api: {
    invoke: async (...args: unknown[]) => { sent.push(args); },
    on: (_channel: string, callback: typeof ask) => { ask = callback; return unsubscribe; },
  } });
  const scope = effectScope();
  scope.run(() => useRecordingClose());
  mockState.recording = true;
  await nextTick();
  expect(sent.splice(0)).toEqual([['recording-state', false], ['recording-state', true]]);

  mockLeave.mockResolvedValueOnce(false);
  await ask();
  mockLeave.mockResolvedValueOnce(true);
  await ask();
  expect(sent.splice(0)).toEqual([
    ['recording-close-reply', 'asked'], ['recording-close-reply', 'cancelled'],
    ['recording-close-reply', 'asked'], ['recording-close-reply', 'confirmed'],
  ]);

  scope.stop();
  expect(unsubscribe).toHaveBeenCalled();
  expect(sent).toEqual([['recording-state', false]]);
});
