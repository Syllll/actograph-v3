/**
 * Ce que le téléphone peut enregistrer dans une chronique, et dans quelle base
 * de temps. Les types ne sont jamais comparés : tout vient du registre partagé.
 */
import {
  ANNOTATIONS_META_KEY,
  CHRONICLE_TYPE_META_KEY,
  EXCHANGE_CHRONOMETER_ZERO_MS,
  getChronicleTypeDefinition,
  inferObservationModeFromMobileReadings,
  isChronicleTypeId,
  mapObservationMode,
  OBSERVATION_META_KEYS,
  ObservationModeEnum,
  ORIGINAL_READINGS_META_KEY,
  planChronicleConversion,
  readChronicleFacts,
  READINGS_ADJUSTMENT_META_KEY,
  resolveChronicleType,
  type ChronicleObservationLike,
} from '@actograph/core';

export interface MobileChronicleLike {
  mode?: string | null;
  video_path?: string | null;
  meta?: Record<string, unknown> | null;
}

type DatedReading = { date: string };

function toCoreObservation(chronicle: MobileChronicleLike): ChronicleObservationLike {
  return {
    mode: mapObservationMode(chronicle.mode),
    videoPath: chronicle.video_path,
    meta: chronicle.meta,
  };
}

/** Avant la base en version 4, l'import perdait le chemin de la vidéo, mais gardait le type déclaré. */
function declaresVideo({ meta }: MobileChronicleLike): boolean {
  const declared = meta?.[CHRONICLE_TYPE_META_KEY];
  return isChronicleTypeId(declared) && getChronicleTypeDefinition(declared).video === 'required';
}

/**
 * Pourquoi une chronique se consulte seulement, ou `null` si elle s'enregistre
 * ici. Une saisie manuelle porte des dates écrites à la main, une vidéo son
 * propre temps : un enregistrement en direct fausserait leurs relevés.
 */
export function getConsultOnlyReason(chronicle: MobileChronicleLike): 'manual' | 'video' | null {
  const { entry, video } = getChronicleTypeDefinition(resolveChronicleType(toCoreObservation(chronicle)));
  if (entry !== 'live') return 'manual';
  return video === 'required' || declaresVideo(chronicle) ? 'video' : null;
}

/** Vrai si « Démarrer » a un sens sur le téléphone. */
export function canRecordChronicle(chronicle: MobileChronicleLike): boolean {
  return getConsultOnlyReason(chronicle) === null;
}

/** Vrai si les relevés sont des durées depuis le zéro du chronomètre. */
export function usesElapsedTime(
  chronicle: MobileChronicleLike,
  readings: readonly DatedReading[],
): boolean {
  return inferObservationModeFromMobileReadings(chronicle.mode, readings) === ObservationModeEnum.Chronometer;
}

/** Relevé posé `elapsedMs` après le zéro du chronomètre. */
export function elapsedToDate(elapsedMs: number): Date {
  return new Date(EXCHANGE_CHRONOMETER_ZERO_MS + elapsedMs);
}

export function dateToElapsedMs(date: Date | string): number {
  return new Date(date).getTime() - EXCHANGE_CHRONOMETER_ZERO_MS;
}

/** Ce qui décrit les relevés de la source, et n'a pas de sens sans eux. */
const SOURCE_READINGS_META_KEYS = [
  ANNOTATIONS_META_KEY,
  READINGS_ADJUSTMENT_META_KEY,
  ORIGINAL_READINGS_META_KEY,
  OBSERVATION_META_KEYS.graphTimeRange,
  OBSERVATION_META_KEYS.graphAxisOrigin,
];

/** Réglages d'une saisie à la main : des années en dates, sans heures, saisies en plages. */
const MANUAL_ENTRY_META_KEYS = [
  OBSERVATION_META_KEYS.endRequired,
  OBSERVATION_META_KEYS.readingsView,
  OBSERVATION_META_KEYS.graphAxisUnit,
  'timeDisplayFormat',
];

/**
 * `mode` et `meta` d'une nouvelle observation partant du protocole de `source`.
 * Le résultat s'enregistre toujours en direct : la vidéo reste avec la source,
 * une saisie manuelle devient une observation en dates ou au chronomètre.
 */
export function buildLiveCopy(
  source: MobileChronicleLike,
  readings: readonly DatedReading[],
): { mode: 'Calendar' | 'Chronometer'; meta: Record<string, unknown> } {
  const mode = usesElapsedTime(source, readings) ? 'Chronometer' : 'Calendar';
  const meta: Record<string, unknown> = { ...source.meta };
  for (const key of SOURCE_READINGS_META_KEYS) delete meta[key];

  const copy = toCoreObservation({ mode, meta });
  const facts = readChronicleFacts(copy);
  if (facts.entry !== 'live') {
    const plan = planChronicleConversion(copy, facts.timeBasis === 'chronometer' ? 'chronometer' : 'direct', {
      hasReadings: false,
      recording: false,
      recordingStarted: false,
    });
    for (const key of MANUAL_ENTRY_META_KEYS) delete meta[key];
    for (const [key, value] of Object.entries(plan.patch?.meta ?? {})) {
      if (value === null) delete meta[key];
      else meta[key] = value;
    }
  } else if (CHRONICLE_TYPE_META_KEY in meta) {
    // Sans sa vidéo, la copie n'est plus du type déclaré.
    meta[CHRONICLE_TYPE_META_KEY] = resolveChronicleType(copy);
  }
  return { mode, meta };
}
