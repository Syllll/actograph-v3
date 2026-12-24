/**
 * Demande de changement de type de la chronique ouverte.
 *
 * Les puces cliquables (`ChronicleTypeChip`) et les menus appellent tous
 * `requestChronicleTypeChange()` : le dialogue de conversion se branche à un
 * seul endroit, avec `registerChronicleTypeChangeHandler`, sans toucher aux
 * écrans qui affichent la puce. Sans gestionnaire (fenêtre détachée), la
 * demande est ignorée et `chronicleTypeChangeAvailable` est faux : la puce
 * n'y est pas cliquable.
 *
 * Un seul gestionnaire à la fois (le dernier enregistré) : deux dialogues ne
 * peuvent pas s'ouvrir pour le même clic.
 */
import { computed, shallowRef } from 'vue';

export type ChronicleTypeChangeHandler = () => void;

const handler = shallowRef<ChronicleTypeChangeHandler | null>(null);

/** Vrai si cette fenêtre peut ouvrir le dialogue de changement de type. */
export const chronicleTypeChangeAvailable = computed(() => handler.value !== null);

/** Enregistre le gestionnaire ; la fonction rendue le retire s'il est encore en place. */
export function registerChronicleTypeChangeHandler(next: ChronicleTypeChangeHandler): () => void {
  handler.value = next;
  return () => {
    if (handler.value === next) handler.value = null;
  };
}

export function requestChronicleTypeChange(): void {
  handler.value?.();
}
