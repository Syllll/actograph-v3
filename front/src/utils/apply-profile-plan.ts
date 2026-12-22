/**
 * Application d'un profil à une chronique existante : choix, pour chaque
 * catégorie continue sans fin explicite, de ce qui terminera ses états.
 * Logique pure, sans accès réseau ni état Vue.
 */
import {
  OBSERVATION_META_KEYS,
  getStateEndObservable,
  isGraphCategoryType,
  isStateEndObservable,
  normalizeProtocolItemAction,
  ProtocolItemActionEnum,
  suggestStateEndObservable,
} from '@actograph/core';

/** Créer un observable de fin, ou ne pas activer la fin explicite. */
export const STATE_END_CHOICE_NEW = '__new__';
export const STATE_END_CHOICE_NONE = '__none__';

interface ObservableLike {
  id: string;
  name: string;
  type?: string;
  meta?: Record<string, unknown> | null;
  graphPreferences?: { color?: string } | null;
}

interface CategoryLike {
  id: string;
  name: string;
  type?: string;
  action?: string | null;
  meta?: Record<string, unknown> | null;
  children?: ObservableLike[] | null;
}

export interface StateEndChoiceRow {
  categoryId: string;
  categoryName: string;
  /** Observables d'état de la catégorie (candidats à devenir la fin). */
  observables: Array<{ id: string; name: string }>;
  /** Observable proposé par son nom ou sa couleur, `null` sinon. */
  suggestedObservableId: string | null;
  /** Choix initial : l'observable suggéré, sinon la création d'une fin. */
  defaultChoice: string;
}

/** Catégories continues qui n'ont pas encore d'observable de fin. */
export function buildStateEndChoiceRows(items: readonly CategoryLike[] | null | undefined): StateEndChoiceRow[] {
  return (items ?? [])
    .filter((item) => isGraphCategoryType(item.type) &&
      normalizeProtocolItemAction(item.action) === ProtocolItemActionEnum.Continuous &&
      !getStateEndObservable(item))
    .map((category) => {
      const observables = (category.children ?? [])
        .filter((child) => !isStateEndObservable(child))
        .map((child) => ({ id: child.id, name: child.name }));
      const suggested = suggestStateEndObservable(category);
      return {
        categoryId: category.id,
        categoryName: category.name,
        observables,
        suggestedObservableId: suggested?.id ?? null,
        defaultChoice: suggested?.id ?? STATE_END_CHOICE_NEW,
      };
    });
}

/** Corps de la requête d'application à partir des choix (par catégorie). */
export function buildApplyProfileRequest(
  rows: readonly StateEndChoiceRow[],
  choices: Readonly<Record<string, string | undefined>>,
): { stateEnds: Array<{ categoryId: string; observableId: string }>; newStateEndCategoryIds: string[] } {
  const stateEnds: Array<{ categoryId: string; observableId: string }> = [];
  const newStateEndCategoryIds: string[] = [];
  for (const row of rows) {
    const choice = choices[row.categoryId] ?? row.defaultChoice;
    if (choice === STATE_END_CHOICE_NONE) continue;
    if (choice === STATE_END_CHOICE_NEW) {
      newStateEndCategoryIds.push(row.categoryId);
    } else if (row.observables.some((observable) => observable.id === choice)) {
      stateEnds.push({ categoryId: row.categoryId, observableId: choice });
    }
  }
  return { stateEnds, newStateEndCategoryIds };
}

/** Requête renvoyée par le dialogue d'application du modèle. */
export type ApplyProfileDialogResult = ReturnType<typeof buildApplyProfileRequest>;

/**
 * Message du dialogue de retrait : rétablissement des réglages sauvegardés à
 * l'application, ou simple retour au vocabulaire pour une chronique créée
 * directement avec le modèle (pas de `meta.profilePrevious`).
 */
export function removeProfileMessageKey(meta: unknown): 'profileUi.removeMessage' | 'profileUi.removeMessageNoBackup' {
  const previous = meta && typeof meta === 'object' && !Array.isArray(meta)
    ? (meta as Record<string, unknown>)[OBSERVATION_META_KEYS.profilePrevious]
    : undefined;
  return previous && typeof previous === 'object' && !Array.isArray(previous)
    ? 'profileUi.removeMessage'
    : 'profileUi.removeMessageNoBackup';
}
