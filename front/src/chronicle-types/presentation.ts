/**
 * Présentation des types de chronique : icône, couleurs, textes et champs du
 * dialogue de création. Le comportement d'un type est décrit dans
 * `@actograph/core` (`CHRONICLE_TYPES`) ; ce registre ne porte que
 * l'affichage. `Record<ChronicleTypeId, …>` : un type ajouté dans core sans sa
 * présentation ne compile pas.
 */
import type { ChronicleTypeId } from '@actograph/core';

/** Champs du dialogue de création propres à certains types (le nom est toujours demandé). */
export type ChronicleCreationField = 'timeBasis' | 'video' | 'description' | 'protocol';

export interface ChronicleTypePresentation {
  readonly icon: string;
  /** Couleurs de la palette Quasar : fond et texte d'une puce. */
  readonly color: string;
  readonly textColor: string;
  /** Clé i18n du nom court (puce). */
  readonly labelKey: string;
  /** Clé i18n du nom long (menu de création). */
  readonly longLabelKey: string;
  readonly descriptionKey: string;
  /** Clé i18n du type avec son article : « Votre chronique est … ». */
  readonly currentPhraseKey: string;
  /** Clé i18n du type visé : « Vous allez la passer en … ». */
  readonly targetPhraseKey: string;
  /** Champs demandés à la création, dans l'ordre d'affichage. */
  readonly creationFields: readonly ChronicleCreationField[];
}

const textKeys = (id: ChronicleTypeId) => ({
  labelKey: `chronicleTypes.${id}.label`,
  longLabelKey: `chronicleTypes.${id}.longLabel`,
  descriptionKey: `chronicleTypes.${id}.description`,
  currentPhraseKey: `chronicleTypes.${id}.currentPhrase`,
  targetPhraseKey: `chronicleTypes.${id}.targetPhrase`,
});

export const CHRONICLE_TYPE_PRESENTATION: Readonly<Record<ChronicleTypeId, ChronicleTypePresentation>> = {
  direct: {
    ...textKeys('direct'),
    icon: 'mdi-binoculars',
    color: 'amber-2',
    textColor: 'deep-orange-10',
    creationFields: ['description', 'protocol'],
  },
  chronometer: {
    ...textKeys('chronometer'),
    icon: 'mdi-timer-outline',
    color: 'blue-2',
    textColor: 'blue-10',
    creationFields: ['description', 'protocol'],
  },
  video: {
    ...textKeys('video'),
    icon: 'mdi-video-outline',
    color: 'deep-purple-2',
    textColor: 'deep-purple-10',
    creationFields: ['video', 'description', 'protocol'],
  },
  manual: {
    ...textKeys('manual'),
    icon: 'mdi-pencil-outline',
    color: 'blue-grey-2',
    textColor: 'blue-grey-10',
    creationFields: ['timeBasis', 'description', 'protocol'],
  },
  parcours: {
    ...textKeys('parcours'),
    icon: 'mdi-timeline-text-outline',
    color: 'teal-2',
    textColor: 'teal-10',
    creationFields: [],
  },
};

/** Ordre des types dans les menus. */
export const CHRONICLE_TYPE_ORDER: readonly ChronicleTypeId[] = [
  'direct',
  'chronometer',
  'video',
  'manual',
  'parcours',
];
