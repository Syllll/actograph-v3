/**
 * Vocabulaire de la chronique courante.
 *
 * Un profil (`observation.meta.profile`) peut renommer quelques notions :
 * pour Parcours, groupe → « grande catégorie », catégorie → « sous-catégorie »,
 * état ou plage → « plage » ; les relevés gardent leur nom. Les libellés
 * propres à un profil vivent sous `profileVocabulary.<profil>.<clé d'origine>` ;
 * `vt(clé)` les choisit quand ils existent et retombe sinon sur la clé
 * d'origine. Sans profil, `vt` équivaut exactement à `t`.
 *
 * Le profil courant est un état de module (`chronicle-profile-state.ts`),
 * alimenté par `useObservation` : les dialogues créés par le plugin Dialog,
 * montés hors de l'arbre des composants, le lisent aussi, et un composant
 * isolé (en test) garde les libellés d'origine.
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ObservationProfile } from '@actograph/core';
import { currentChronicleProfile as currentProfile, syncChronicleProfile } from './chronicle-profile-state';

export { syncChronicleProfile };

/** Clé du libellé à utiliser : celle du profil si elle existe, sinon `key`. */
export function resolveVocabularyKey(
  key: string,
  profile: ObservationProfile | null,
  exists: (candidate: string) => boolean,
): string {
  if (!profile) return key;
  const candidate = `profileVocabulary.${profile}.${key}`;
  return exists(candidate) ? candidate : key;
}

export const useChronicleVocabulary = () => {
  const { t, te } = useI18n();
  const profile = computed(() => currentProfile.value);

  /** `t` qui tient compte du profil de la chronique courante. */
  const vt = (key: string, params?: Record<string, unknown>): string => {
    const resolved = resolveVocabularyKey(key, currentProfile.value, (candidate) => te(candidate));
    return params ? t(resolved, params) : t(resolved);
  };

  return { profile, vt };
};
