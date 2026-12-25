/** @jest-environment jsdom */
import { useLeaveRecording } from './use-leave-recording';

const mockConfirm = jest.fn();
const mockCalls: string[] = [];
const mockSettle = jest.fn();
const mockObservation = {
  sharedState: { currentObservation: null as { id: number; name: string } | null, isPlaying: false, startTime: null as number | null },
  timerMethods: { stopTimer: jest.fn() },
  readings: { methods: { autoCorrectReadings: jest.fn(), settleReadings: () => mockSettle() } },
};
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/utils/dialog-promise', () => ({ confirmDialog: (options: unknown) => mockConfirm(options) }));

beforeEach(() => {
  jest.resetAllMocks();
  mockCalls.length = 0;
  Object.assign(mockObservation.sharedState, { currentObservation: { id: 1, name: 'Séance' }, isPlaying: true, startTime: 5 });
  mockConfirm.mockResolvedValue(true);
  mockObservation.timerMethods.stopTimer.mockImplementation(() => {
    mockCalls.push('fin');
    Object.assign(mockObservation.sharedState, { isPlaying: false, startTime: null });
  });
  mockObservation.readings.methods.autoCorrectReadings.mockImplementation(() => { mockCalls.push('correction'); });
  mockSettle.mockImplementation(async () => { mockCalls.push('enregistrement'); });
});

it('ne demande rien hors enregistrement', async () => {
  Object.assign(mockObservation.sharedState, { isPlaying: false, startTime: null });
  expect(await useLeaveRecording().leaveRecording()).toBe(true);
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(mockCalls).toEqual([]);
});

it.each([['en cours', true], ['en pause', false]])('séance %s : termine et enregistre avant de continuer', async (_label, isPlaying) => {
  mockObservation.sharedState.isPlaying = isPlaying;
  expect(await useLeaveRecording().leaveRecording()).toBe(true);
  expect(mockCalls).toEqual(['fin', 'correction', 'enregistrement']);
});

it('annuler laisse la séance continuer', async () => {
  mockConfirm.mockResolvedValue(false);
  expect(await useLeaveRecording().leaveRecording()).toBe(false);
  expect(mockCalls).toEqual([]);
});

it('ne termine rien si une autre chronique s’est ouverte pendant la question', async () => {
  mockConfirm.mockImplementation(async () => { mockObservation.sharedState.currentObservation = { id: 2, name: 'Autre' }; return true; });
  expect(await useLeaveRecording().leaveRecording()).toBe(false);
  expect(mockCalls).toEqual([]);
});

it('garde la chronique ouverte si les relevés ne s’enregistrent pas', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockSettle.mockRejectedValue(new Error('hors ligne'));
  expect(await useLeaveRecording().leaveRecording()).toBe(false);
});
