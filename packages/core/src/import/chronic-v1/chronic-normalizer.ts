import { IChronicV1 } from './types/chronic-v1.types';
import { ProtocolV1Converter } from './converter/protocol-converter';
import { ReadingV1Converter } from './converter/reading-converter';
import { INormalizedImport } from '../types';
import { ObservationModeEnum } from '../../enums';
import {
  getCalendarDateParts,
  isValidTimeZone,
  parseCalendarDateTimeInTimeZone,
  utcMsFromCivil,
} from '../../utils/observation-time-zone';

const QUARTER_HOUR_MS = 15 * 60 * 1000;

export interface INormalizeChronicV1Options {
  /**
   * Fuseau IANA de la personne qui importe. Le format V1 note l'heure affichée
   * par l'horloge, sans fuseau : à préciser dès que la machine qui lit le
   * fichier n'est pas la sienne (serveur web en UTC).
   */
  timeZone?: string;
}

/**
 * Normalize chronic v1 data to common import format
 * 
 * @param chronic - Parsed chronic v1 data
 * @param options - Time zone in which the wall-clock times are read
 * @returns Normalized import data
 */
export function normalizeChronicV1Data(
  chronic: IChronicV1,
  options: INormalizeChronicV1Options = {},
): INormalizedImport {
  const isCalendar = chronic.modeManager?.currentMode === ObservationModeEnum.Calendar;
  const timeZone = isCalendar && isValidTimeZone(options.timeZone) ? options.timeZone : undefined;

  // Une observation tient en quelques heures : le décalage du fuseau n'est
  // cherché qu'une fois par quart d'heure, pas à chaque relevé.
  const offsets = new Map<number, number>();

  // Le lecteur binaire rend l'heure de l'horloge dans le fuseau de la machine.
  const toInstant = (time: Date): Date => {
    // Une date illisible est refusée plus loin, avec le nom du relevé.
    if ((isCalendar && !timeZone) || Number.isNaN(time.getTime())) return time;
    const wallMs = utcMsFromCivil(getCalendarDateParts(time));
    // Une durée part du zéro du chronomètre, fixé en UTC.
    if (!timeZone) return new Date(wallMs);
    const quarter = Math.floor(wallMs / QUARTER_HOUR_MS);
    let offset = offsets.get(quarter);
    if (offset === undefined) {
      const wallText = new Date(wallMs).toISOString().slice(0, -1);
      const instant = parseCalendarDateTimeInTimeZone(wallText, timeZone) ?? time;
      offset = instant.getTime() - wallMs;
      offsets.set(quarter, offset);
    }
    return new Date(wallMs + offset);
  };

  const protocolConverter = new ProtocolV1Converter();
  const readingConverter = new ReadingV1Converter();

  // Convert protocol
  let protocolNormalized: INormalizedImport['protocol'];
  if (chronic.protocol) {
    const converted = protocolConverter.convert(chronic.protocol);
    protocolNormalized = {
      name: converted.name,
      description: converted.description,
      categories: converted.categories,
    };
  }

  // Convert readings
  const readingsNormalized = readingConverter.convert(
    chronic.reading?.readings || [],
  ).map((reading) => ({ ...reading, dateTime: toInstant(reading.dateTime) }));

  return {
    observation: {
      name: chronic.name || 'Chronique importée',
      description: undefined,
      videoPath:
        chronic.reading?.hasLinkedVideoFile && chronic.reading.mediaFilePath
          ? chronic.reading.mediaFilePath
          : undefined,
      mode: isCalendar ? ObservationModeEnum.Calendar : ObservationModeEnum.Chronometer,
      meta: timeZone ? { timeZone } : undefined,
    },
    protocol: protocolNormalized,
    readings: readingsNormalized,
  };
}

