import { normalizeGraphAxisOrigin } from '@actograph/core';

/**
 * Champ « Origine de l'axe » du menu « Affichage » : saisie masquée JJ/MM/AAAA, comme
 * les autres dates de l'application, stockée en `YYYY-MM-DD`
 * (`observation.meta.graphAxisOrigin`). Logique pure.
 */

/** `YYYY-MM-DD` (ou instant ISO) vers `JJ/MM/AAAA` ; vide si absente. */
export function axisOriginToDisplay(origin: string | null | undefined): string {
  const match = typeof origin === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(origin) : null;
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

/**
 * Lecture du champ : `incomplete` tant que le masque n'est pas rempli,
 * `invalid` pour une date qui n'existe pas, sinon la date `YYYY-MM-DD`.
 */
export function axisOriginFromDisplay(
  text: string | number | null | undefined,
): { origin: string } | { status: 'incomplete' | 'invalid' } {
  const value = text == null ? '' : String(text).trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) return { status: 'incomplete' };
  const origin = normalizeGraphAxisOrigin(`${match[3]}-${match[2]}-${match[1]}`);
  return origin ? { origin } : { status: 'invalid' };
}
