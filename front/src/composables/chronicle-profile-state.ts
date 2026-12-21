/**
 * Profil de la chronique ouverte, en état de module (sans dépendance à
 * l'interface ni à vue-i18n) : alimenté par `useObservation`, lu par
 * `useChronicleVocabulary`, y compris dans les dialogues montés par le
 * plugin Dialog, hors de l'arbre des composants.
 */
import { ref } from 'vue';
import { getObservationProfile, type ObservationProfile } from '@actograph/core';

export const currentChronicleProfile = ref<ObservationProfile | null>(null);

/** Met à jour le profil courant depuis la `meta` de la chronique ouverte. */
export function syncChronicleProfile(meta: unknown): void {
  currentChronicleProfile.value = getObservationProfile(meta);
}
