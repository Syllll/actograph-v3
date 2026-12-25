import {
  CHRONICLE_INTERFACE_META_KEY,
  CHRONICLE_TYPE_META_KEY,
  getChronicleTypeDefinition,
  hasOnlyAutomaticStart,
  type IReading,
  isEndRequired,
  isManualEntry,
  normalizeCategoryGroups,
  OBSERVATION_META_KEYS,
  ObservationModeEnum,
  readChronicleFacts,
  readChronicleMeta,
  ReadingTypeEnum,
  resolveChronicleType,
} from '@actograph/core';
import { ConflictException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';

export interface MergeSource {
  name?: string | null;
  mode?: ObservationModeEnum | null;
  videoPath?: string | null;
  meta?: unknown;
  readings: IReading[];
}

/** Réglages repris quand les deux chroniques ont la même valeur. */
const SHARED_META_KEYS: readonly string[] = [
  CHRONICLE_INTERFACE_META_KEY,
  'timeDisplayFormat',
  OBSERVATION_META_KEYS.graphAxisUnit,
  OBSERVATION_META_KEYS.graphFriezeHeight,
  OBSERVATION_META_KEYS.graphFriezeLabels,
  OBSERVATION_META_KEYS.readingsView,
  OBSERVATION_META_KEYS.newCategoryDefaults,
  OBSERVATION_META_KEYS.pausesInStatistics,
  OBSERVATION_META_KEYS.sessionGapsInStatistics,
];
const TIME_ZONE_META_KEY = 'timeZone';

/** Relevés à fusionner : le Début posé tout seul par l'app n'en est pas un. */
export function readingsToMerge(source: MergeSource): IReading[] {
  return hasOnlyAutomaticStart(source, source.readings) ? [] : source.readings;
}

/** Refuse une fusion dont le résultat n'aurait pas de sens. */
export function assertMergeable(sources: readonly MergeSource[]): void {
  const [first, second] = sources.map(readChronicleFacts);
  if (first.timeBasis !== second.timeBasis) {
    throw new ConflictException({
      code: 'MERGE_TIME_BASIS_MISMATCH',
      message:
        'Une chronique en dates et une chronique au chronomètre ne peuvent pas être fusionnées.',
    });
  }
  for (const source of sources) {
    const readings = readingsToMerge(source);
    if (
      readings.length &&
      isEndRequired(source.meta) &&
      !readings.some(({ type }) => type === ReadingTypeEnum.STOP)
    ) {
      throw new ConflictException({
        code: 'MERGE_MISSING_END',
        chronicleName: source.name ?? '',
        message: `La chronique « ${
          source.name ?? ''
        } » n’a pas de relevé de fin. Ajoutez-le avant de fusionner.`,
      });
    }
  }
}

/** Vrai pour deux observations de la même vidéo : leurs temps se correspondent. */
export function isSameVideo(sources: readonly MergeSource[]): boolean {
  const [first, second] = sources;
  return (
    sources.every((source) => readChronicleFacts(source).video) &&
    first.videoPath === second.videoPath
  );
}

/** Vrai si la seconde chronique doit être placée à la suite de la première. */
export function mustPlaceEndToEnd(sources: readonly MergeSource[]): boolean {
  return (
    readChronicleFacts(sources[0]).timeBasis === 'chronometer' &&
    !isSameVideo(sources)
  );
}

/** Union des groupes de catégories, dans l'ordre des sources. */
function mergeCategoryGroups(metas: ReadonlyArray<Record<string, unknown>>) {
  return normalizeCategoryGroups(
    metas.flatMap((meta) =>
      normalizeCategoryGroups(meta[OBSERVATION_META_KEYS.categoryGroups]),
    ),
  );
}

/**
 * Base de temps, vidéo et réglages de la chronique fusionnée. Le type est gardé
 * quand les deux chroniques ont le même ; sinon, il se déduit de ce qu'elles ont
 * en commun. Un réglage qui diffère reprend la valeur par défaut du type.
 */
export function mergeChronicleSettings(sources: readonly MergeSource[]): {
  mode: ObservationModeEnum | undefined;
  videoPath: string | undefined;
  meta: Record<string, unknown>;
} {
  const metas = sources.map((source) => ({ ...readChronicleMeta(source) }));
  const [type, otherType] = sources.map((source) =>
    resolveChronicleType(source),
  );
  const definition =
    type === otherType ? getChronicleTypeDefinition(type) : null;
  const defaults = definition?.creation.meta() ?? {};
  const meta: Record<string, unknown> = {};

  if (sources.every(isManualEntry)) {
    meta.entryMode = 'manual';
    if (metas.some((source) => isEndRequired(source))) {
      meta[OBSERVATION_META_KEYS.endRequired] = true;
    }
  }
  if (
    definition?.mustBeDeclared ||
    (definition && metas.some((source) => source[CHRONICLE_TYPE_META_KEY]))
  ) {
    meta[CHRONICLE_TYPE_META_KEY] = type;
  }

  for (const key of SHARED_META_KEYS) {
    const [value, other] = metas.map((source) => source[key]);
    const kept = isDeepStrictEqual(value, other) ? value : defaults[key];
    if (kept !== undefined) meta[key] = kept;
  }
  const groups = mergeCategoryGroups(metas);
  if (groups.length) meta[OBSERVATION_META_KEYS.categoryGroups] = groups;
  const timeZone = metas
    .map((source) => source[TIME_ZONE_META_KEY])
    .find((value) => typeof value === 'string');
  if (timeZone) meta[TIME_ZONE_META_KEY] = timeZone;

  return {
    mode: sources.find(({ mode }) => mode)?.mode ?? undefined,
    videoPath: isSameVideo(sources)
      ? sources[0].videoPath ?? undefined
      : undefined,
    meta,
  };
}
