/**
 * Saisie d'un champ de la liste des annotations, enregistrée en le quittant.
 *
 * Rien n'est écrit tant que l'utilisateur n'a rien changé. Si l'enregistrement
 * échoue, le champ garde le texte, et une liste rouverte le retrouve.
 */
import { onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { useObservation } from 'src/composables/use-observation';
import type { WriteOutcome } from './use-graph-annotations';

/** Textes saisis, pas encore enregistrés, par chronique et par champ. */
const unsaved = new Map<string, string>();

export interface SavedDraft {
  draft: Ref<string>;
  /** Le dernier enregistrement a échoué. */
  failed: Ref<boolean>;
  edit: (value: string | number | null) => void;
  /** Rend au champ le texte enregistré. */
  reset: () => void;
  save: () => Promise<void>;
}

export function useSavedDraft(
  field: string,
  stored: () => string,
  write: (value: string) => Promise<WriteOutcome>,
): SavedDraft {
  const observation = useObservation();
  const observationId = () => observation.sharedState.currentObservation?.id;
  const openedFor = observationId();
  const key = `${openedFor}|${field}`;

  const draft = ref(unsaved.get(key) ?? stored());
  const failed = ref(unsaved.has(key));
  let edited = failed.value;

  // Annulée, rétablie ou écrite ailleurs : une saisie en cours n'est pas remplacée.
  watch(stored, (value) => { if (!edited) draft.value = value; });

  const settle = () => {
    unsaved.delete(key);
    failed.value = false;
    edited = false;
    draft.value = stored();
  };

  const save = async () => {
    if (!edited) return;
    const value = draft.value;
    // La chronique a changé : ce texte n'est pas pour la nouvelle.
    const outcome = observationId() === openedFor ? await write(value) : 'failed';
    if (outcome === 'failed' || observationId() !== openedFor) {
      if (outcome !== 'written') unsaved.set(key, value);
      failed.value = true;
    } else if (draft.value === value) settle();
  };
  onBeforeUnmount(() => { void save(); });

  return {
    draft,
    failed,
    edit: (value) => {
      draft.value = String(value ?? '');
      edited = true;
    },
    reset: settle,
    save,
  };
}
