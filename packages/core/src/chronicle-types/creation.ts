/** Valeurs de départ d'une nouvelle chronique, d'après son type. */
import { ObservationModeEnum } from '../enums';
import {
  CHRONICLE_TYPE_META_KEY,
  getChronicleTypeDefinition,
  type ChronicleTimeBasis,
  type ChronicleTypeId,
} from './registry';

/** `observation.mode` de chaque base de temps. */
export const CHRONICLE_TIME_BASIS_MODES: Readonly<Record<ChronicleTimeBasis, ObservationModeEnum>> = {
  calendar: ObservationModeEnum.Calendar,
  chronometer: ObservationModeEnum.Chronometer,
};

export interface ChronicleCreationOptions {
  /** Dates ou durées ; ignoré par un type qui impose sa base de temps. */
  timeBasis?: ChronicleTimeBasis;
}

export interface ChronicleCreation {
  mode: ObservationModeEnum;
  meta: Record<string, unknown>;
}

/**
 * `mode` et `meta` d'une nouvelle chronique. L'interface n'est pas écrite :
 * la chronique s'ouvre dans celle par défaut de son type. Le fichier vidéo
 * (`videoPath`) reste fourni par l'appelant.
 */
export function buildChronicleCreation(
  typeId: ChronicleTypeId,
  options: ChronicleCreationOptions = {},
): ChronicleCreation {
  const { timeBasis, entry, creation } = getChronicleTypeDefinition(typeId);
  const chosen = timeBasis === 'any' ? options.timeBasis ?? creation.timeBasis : timeBasis;
  return {
    mode: CHRONICLE_TIME_BASIS_MODES[chosen],
    meta: {
      [CHRONICLE_TYPE_META_KEY]: typeId,
      ...(entry === 'manual' ? { entryMode: 'manual' } : {}),
      ...creation.meta(),
    },
  };
}
