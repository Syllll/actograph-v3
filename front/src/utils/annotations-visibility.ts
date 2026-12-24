/**
 * Affichage des annotations : la valeur enregistrée dans la chronique, ou le
 * choix local fait sur une chronique qu'on ne peut pas écrire. Partagé par
 * `use-graph-annotations` et la case « Avec les annotations » des exports.
 */
import { shallowRef } from 'vue';

const localVisibility = shallowRef<{ observationId: number; visible: boolean } | null>(null);

/** `null` : revenir à la valeur enregistrée. */
export function setLocalAnnotationsVisibility(choice: { observationId: number; visible: boolean } | null): void {
  localVisibility.value = choice;
}

export function annotationsDisplayed(observationId: number | null | undefined, stored: boolean): boolean {
  const local = localVisibility.value;
  return local && local.observationId === observationId ? local.visible : stored;
}
