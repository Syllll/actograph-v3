import { Dialog } from 'quasar';
import { holdEditorOpen } from './open-editors';

type DialogOptions = Parameters<typeof Dialog.create>[0];

/** Attend `ok` (`accept` en tire la réponse) ou une fermeture (`closed`). */
function settleDialog<T>(options: DialogOptions, accept: (value: unknown) => T, closed: T): Promise<T> {
  return new Promise((resolve) => {
    const release = holdEditorOpen();
    // Une promesse ne se résout qu'une fois : les fermetures qui suivent sont sans effet.
    const settle = (value: T) => {
      release();
      resolve(value);
    };
    Dialog.create(options)
      .onOk((value: unknown) => settle(accept(value)))
      .onCancel(() => settle(closed))
      .onDismiss(() => settle(closed));
  });
}

/** Ouvre un dialogue et attend `ok` (valeur) ou une fermeture (`null`). */
export function askDialog<T>(options: DialogOptions): Promise<T | null> {
  return settleDialog<T | null>(options, (value) => value as T, null);
}

/**
 * Confirmation : vrai seulement sur « ok ». Un dialogue simple (sans saisie)
 * émet `ok` sans valeur : on ne peut donc pas tester la valeur reçue.
 */
export function confirmDialog(options: DialogOptions): Promise<boolean> {
  return settleDialog(options, () => true, false);
}
