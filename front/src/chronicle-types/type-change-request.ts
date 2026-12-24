/**
 * Demande de changement de type de la chronique ouverte.
 *
 * Les puces cliquables (`ChronicleTypeChip`) appellent toutes
 * `requestChronicleTypeChange()` : le dialogue de conversion se branche à un
 * seul endroit, avec `registerChronicleTypeChangeHandler`, sans toucher aux
 * écrans qui affichent la puce. Sans gestionnaire, la demande est ignorée.
 *
 * Un seul gestionnaire à la fois (le dernier enregistré) : deux dialogues ne
 * peuvent pas s'ouvrir pour le même clic.
 */
export type ChronicleTypeChangeHandler = () => void;

let handler: ChronicleTypeChangeHandler | null = null;

/** Enregistre le gestionnaire ; la fonction rendue le retire s'il est encore en place. */
export function registerChronicleTypeChangeHandler(next: ChronicleTypeChangeHandler): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

export function requestChronicleTypeChange(): void {
  handler?.();
}
