import { Dialog } from 'quasar';
import { askDialog, confirmDialog } from './dialog-promise';

jest.mock('quasar', () => ({ Dialog: { create: jest.fn() } }));

type Handler = (value?: unknown) => void;

/** Dialogue factice : enregistre les rappels, puis déclenche l'issue voulue. */
function mockDialog(outcome: 'ok' | 'cancel', value?: unknown) {
  const handlers: Record<string, Handler> = {};
  const chain = {
    onOk: (fn: Handler) => { handlers.ok = fn; return chain; },
    onCancel: (fn: Handler) => { handlers.cancel = fn; return chain; },
    onDismiss: (fn: Handler) => { handlers.dismiss = fn; return chain; },
  };
  (Dialog.create as jest.Mock).mockImplementation(() => {
    queueMicrotask(() => {
      if (outcome === 'ok') handlers.ok(value);
      else handlers.cancel();
      handlers.dismiss();
    });
    return chain;
  });
}

it('confirms a plain dialog whose ok event carries no value', async () => {
  mockDialog('ok', undefined);
  await expect(confirmDialog({ message: 'Retirer ?' })).resolves.toBe(true);
  // Un « ok » sans valeur ne doit pas être pris pour une annulation.
  mockDialog('ok', undefined);
  await expect(askDialog({ message: 'Retirer ?' })).resolves.toBeUndefined();
});

it('treats cancel and dismissal as a refusal', async () => {
  mockDialog('cancel');
  await expect(confirmDialog({ message: 'Retirer ?' })).resolves.toBe(false);
  mockDialog('cancel');
  await expect(askDialog({ message: 'Choix' })).resolves.toBeNull();
});

it('returns the value of a component dialog', async () => {
  mockDialog('ok', { stateEnds: [] });
  await expect(askDialog({ message: 'Choix' })).resolves.toEqual({ stateEnds: [] });
});
