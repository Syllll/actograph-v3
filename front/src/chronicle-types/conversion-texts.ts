/**
 * Textes d'un plan de conversion. Les tables sont exhaustives : un blocage ou
 * un effet ajouté dans `@actograph/core` sans son texte ne compile pas.
 */
import type {
  ChronicleConversionBlocker,
  ChronicleConversionEffect,
  ChronicleConversionPlan,
} from '@actograph/core';

export const CONVERSION_BLOCKER_TEXT_KEYS: Readonly<Record<ChronicleConversionBlocker, string>> = {
  sameType: 'chronicleTypes.convert.blockers.sameType',
  timeBasisHasReadings: 'chronicleTypes.convert.blockers.timeBasisHasReadings',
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
};

/** Aucun effet : seul le type change (Parcours déjà en interface complète → Saisie manuelle). */
export const CONVERSION_NO_EFFECT_TEXT_KEY = 'chronicleTypes.convert.noEffect';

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
