import { RecordingCloseGuard } from '../recording-close-guard';

const create = () => {
  const calls = { ask: jest.fn(), closeWindow: jest.fn(), quit: jest.fn() };
  return { calls, guard: new RecordingCloseGuard(calls) };
};

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

it('laisse fermer hors enregistrement', () => {
  const { guard, calls } = create();
  expect(guard.hold('close')).toBe(false);
  expect(guard.hold('quit')).toBe(false);
  expect(calls.ask).not.toHaveBeenCalled();
});

it.each([['close', 'closeWindow'], ['quit', 'quit']] as const)('%s : demande une fois, puis reprend l’action confirmée', (action, method) => {
  const { guard, calls } = create();
  guard.setRecording(true);
  expect(guard.hold(action)).toBe(true);
  expect(guard.hold(action)).toBe(true);
  expect(calls.ask).toHaveBeenCalledTimes(1);
  guard.reply('asked');
  // L'utilisateur prend son temps ; la séance se termine avant la confirmation.
  jest.advanceTimersByTime(600_000);
  guard.setRecording(false);
  expect(guard.hold(action)).toBe(true);
  expect(calls[method]).not.toHaveBeenCalled();
  guard.reply('confirmed');
  expect(calls[method]).toHaveBeenCalledTimes(1);
  expect(guard.hold(action)).toBe(false);
});

it('annuler garde la fenêtre, et la question revient à la demande suivante', () => {
  const { guard, calls } = create();
  guard.setRecording(true);
  guard.hold('close');
  guard.reply('asked');
  guard.reply('cancelled');
  jest.advanceTimersByTime(600_000);
  expect(calls.closeWindow).not.toHaveBeenCalled();
  expect(guard.hold('close')).toBe(true);
  expect(calls.ask).toHaveBeenCalledTimes(2);
});

it('quitter pendant la question de la fenêtre quitte l’application', () => {
  const { guard, calls } = create();
  guard.setRecording(true);
  guard.hold('close');
  guard.hold('quit');
  guard.reply('confirmed');
  expect(calls.quit).toHaveBeenCalledTimes(1);
  expect(calls.closeWindow).not.toHaveBeenCalled();
});

it('ferme quand même si la fenêtre ne répond pas', () => {
  const { guard, calls } = create();
  guard.setRecording(true);
  guard.hold('quit');
  jest.advanceTimersByTime(3_000);
  expect(calls.quit).toHaveBeenCalledTimes(1);
  expect(guard.hold('quit')).toBe(false);
});

it('ne retient pas l’arrêt de l’ordinateur, même question ouverte', () => {
  const { guard, calls } = create();
  guard.setRecording(true);
  guard.hold('close');
  guard.reply('asked');
  guard.forceClose();
  expect(guard.hold('quit')).toBe(false);
  expect(calls.ask).toHaveBeenCalledTimes(1);
});

it('demande de nouveau si l’arrêt de l’ordinateur a été annulé', () => {
  const { guard } = create();
  guard.setRecording(true);
  guard.forceClose();
  expect(guard.hold('close')).toBe(false);
  jest.advanceTimersByTime(60_000);
  expect(guard.hold('close')).toBe(true);
});

it('oublie la question d’une fenêtre disparue ou rechargée', () => {
  const { guard, calls } = create();
  guard.setRecording(true);
  guard.hold('quit');
  guard.reset();
  jest.advanceTimersByTime(3_000);
  expect(calls.quit).not.toHaveBeenCalled();
  expect(guard.hold('quit')).toBe(false);
});
