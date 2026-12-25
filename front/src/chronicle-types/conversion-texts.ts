/**
 * Textes d'un plan de conversion. Les tables sont exhaustives : un blocage ou
 * un effet ajouté dans `@actograph/core` sans son texte ne compile pas.
 */
import type {
  ChronicleConversionBlocker,
  ChronicleConversionEffect,
  ChronicleConversionNoReturn,
  ChronicleConversionPlan,
} from '@actograph/core';
import { CHRONICLE_TYPE_PRESENTATION } from './presentation';

export const CONVERSION_BLOCKER_TEXT_KEYS: Readonly<Record<ChronicleConversionBlocker, string>> = {
  sameType: 'chronicleTypes.convert.blockers.sameType',
  timeBasisHasReadings: 'chronicleTypes.convert.blockers.timeBasisHasReadings',
  entryToLiveHasReadings: 'chronicleTypes.convert.blockers.entryToLiveHasReadings',
  timeBasisHasVideo: 'chronicleTypes.convert.blockers.timeBasisHasVideo',
  entryWhileRecording: 'chronicleTypes.convert.blockers.entryWhileRecording',
  videoRecordingStarted: 'chronicleTypes.convert.blockers.videoRecordingStarted',
  videoCannotBeRemoved: 'chronicleTypes.convert.blockers.videoCannotBeRemoved',
};

export const CONVERSION_EFFECT_TEXT_KEYS: Readonly<Record<ChronicleConversionEffect, string>> = {
  interfaceToAtelier: 'chronicleTypes.convert.effects.interfaceToAtelier',
  interfaceToFull: 'chronicleTypes.convert.effects.interfaceToFull',
  entryToManual: 'chronicleTypes.convert.effects.entryToManual',
  entryToLive: 'chronicleTypes.convert.effects.entryToLive',
  timeBasisToChronometer: 'chronicleTypes.convert.effects.timeBasisToChronometer',
  timeBasisToCalendar: 'chronicleTypes.convert.effects.timeBasisToCalendar',
  videoAttached: 'chronicleTypes.convert.effects.videoAttached',
  videoHidden: 'chronicleTypes.convert.effects.videoHidden',
  endReadingRequired: 'chronicleTypes.convert.effects.endReadingRequired',
  hoursStayHidden: 'chronicleTypes.convert.effects.hoursStayHidden',
  durationsShownInDays: 'chronicleTypes.convert.effects.durationsShownInDays',
  categoryDefaultsSet: 'chronicleTypes.convert.effects.categoryDefaultsSet',
  categoryDefaultsRemoved: 'chronicleTypes.convert.effects.categoryDefaultsRemoved',
  automaticStartRemoved: 'chronicleTypes.convert.effects.automaticStartRemoved',
  automaticStartReplaced: 'chronicleTypes.convert.effects.automaticStartReplaced',
  automaticStartAdded: 'chronicleTypes.convert.effects.automaticStartAdded',
  annotationsMoved: 'chronicleTypes.convert.effects.annotationsMoved',
};

export const CONVERSION_NO_RETURN_TEXT_KEYS: Readonly<Record<ChronicleConversionNoReturn, string>> = {
  videoAttached: 'chronicleTypes.convert.irreversible',
  readingsStayManual: 'chronicleTypes.convert.irreversibleReadings',
};

/** Aucun effet : seul le type change (Parcours déjà en interface complète → Saisie manuelle). */
export const CONVERSION_NO_EFFECT_TEXT_KEY = 'chronicleTypes.convert.noEffect';

/**
 * Effets qui touchent aux données : dits dans la phrase sur les données, à la
 * place de « Vos données ne changent pas », et non dans « Ce qui change ».
 */
const DATA_EFFECTS: ReadonlySet<ChronicleConversionEffect> = new Set<ChronicleConversionEffect>([
  'automaticStartRemoved', 'automaticStartReplaced', 'automaticStartAdded', 'annotationsMoved',
]);

/** Message de confirmation d'un plan possible, en clés i18n, dans l'ordre d'affichage. */
export interface ConversionMessage {
  /** « Votre chronique est {from}. Vous allez la passer en {to}. » */
  introKey: string;
  fromKey: string;
  toKey: string;
  /** Ce que deviennent les données, une phrase par clé. */
  dataKeys: string[];
  /** Ce qui change, une ligne par clé. */
  effectKeys: string[];
  reversibleKey: string;
}

export function conversionMessage(plan: ChronicleConversionPlan): ConversionMessage {
  const textsOf = (effects: ChronicleConversionEffect[]) =>
    effects.map((effect) => CONVERSION_EFFECT_TEXT_KEYS[effect]);
  const dataKeys = textsOf(plan.effects.filter((effect) => DATA_EFFECTS.has(effect)));
  const effectKeys = textsOf(plan.effects.filter((effect) => !DATA_EFFECTS.has(effect)));
  return {
    introKey: 'chronicleTypes.convert.intro',
    fromKey: CHRONICLE_TYPE_PRESENTATION[plan.from].currentPhraseKey,
    toKey: CHRONICLE_TYPE_PRESENTATION[plan.to].targetPhraseKey,
    dataKeys: dataKeys.length
      ? ['chronicleTypes.convert.dataKept', ...dataKeys]
      : ['chronicleTypes.convert.dataUnchanged'],
    effectKeys: effectKeys.length ? effectKeys : [CONVERSION_NO_EFFECT_TEXT_KEY],
    reversibleKey: plan.noReturnReason
      ? CONVERSION_NO_RETURN_TEXT_KEYS[plan.noReturnReason]
      : 'chronicleTypes.convert.reversible',
  };
}

/** La chronique ouverte n'est pas modifiable dans cette fenêtre. */
export const CONVERSION_LOCKED_TEXT_KEY = 'chronicleTypes.convert.locked';

/**
 * Raison d'un refus, en une phrase. Le premier blocage suffit : core range
 * d'abord ceux qui sont définitifs (relevés), puis ceux que l'on peut lever.
 */
export function conversionRefusalTextKey(plan: ChronicleConversionPlan | null): string {
  const blocker = plan?.blockers[0];
  if (blocker) return CONVERSION_BLOCKER_TEXT_KEYS[blocker];
  return plan?.needsVideoFile ? 'chronicleTypes.convert.videoRequired' : CONVERSION_LOCKED_TEXT_KEY;
}
