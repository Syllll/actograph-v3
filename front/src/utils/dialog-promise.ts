import { Dialog } from 'quasar';

type DialogOptions = Parameters<typeof Dialog.create>[0];

/** Ouvre un dialogue et attend `ok` (valeur) ou une fermeture (`null`). */
export function askDialog<T>(options: DialogOptions): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: T | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    Dialog.create(options)
      .onOk((value: T) => settle(value))
      .onCancel(() => settle(null))
      .onDismiss(() => settle(null));
  });
}

/**
 * Confirmation : vrai seulement sur « ok ». Un dialogue simple (sans saisie)
 * émet `ok` sans valeur : on ne peut donc pas tester la valeur reçue.
 */
export function confirmDialog(options: DialogOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    Dialog.create(options)
      .onOk(() => settle(true))
      .onCancel(() => settle(false))
      .onDismiss(() => settle(false));
  });
}
