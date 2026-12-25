/**
 * Mobile compatibility utilities
 * 
 * These functions handle the conversion between mobile data formats
 * (which may use uppercase strings) and core enums (which use lowercase values).
 * 
 * This centralizes all mobile ↔ core conversions in one place.
 */

import {
  ReadingTypeEnum,
  ProtocolItemTypeEnum,
  ProtocolItemActionEnum,
  BackgroundPatternEnum,
  DisplayModeEnum,
  ObservationModeEnum,
  ObservationType,
} from '../enums';
import type { IObservation, IProtocol, IProtocolItem, IReading, IGraphPreferences } from '../types';
import {
  MOBILE_GRAPH_STROKE_WIDTH_META_KEY,
  MOBILE_GRAPH_SUPPORT_CATEGORY_ID_META_KEY,
  readMobileGraphExtras,
} from './graph-preferences';
import { EXCHANGE_CHRONOMETER_ZERO_MS } from '../exchange/documents';

/**
 * Maps a mobile reading type string to the core enum.
 * Handles both uppercase (mobile DB) and lowercase (core) formats.
 * 
 * @example
 * mapReadingType('START') // → ReadingTypeEnum.START ('start')
 * mapReadingType('start') // → ReadingTypeEnum.START ('start')
 */
export function mapReadingType(type: string | null | undefined): ReadingTypeEnum {
  if (!type) return ReadingTypeEnum.DATA;
  
  const normalized = type.toLowerCase();
  
  switch (normalized) {
    case 'start':
      return ReadingTypeEnum.START;
    case 'stop':
      return ReadingTypeEnum.STOP;
    case 'pause_start':
      return ReadingTypeEnum.PAUSE_START;
    case 'pause_end':
      return ReadingTypeEnum.PAUSE_END;
    case 'data':
    default:
      return ReadingTypeEnum.DATA;
  }
}

/**
 * Maps a mobile protocol item type string to the core enum.
 */
export function mapProtocolItemType(type: string | null | undefined): ProtocolItemTypeEnum {
  if (!type) return ProtocolItemTypeEnum.Observable;
  
  const normalized = type.toLowerCase();
  
  return normalized === 'category' 
    ? ProtocolItemTypeEnum.Category 
    : ProtocolItemTypeEnum.Observable;
}

/**
 * Maps a mobile action string to the core enum.
 */
export function mapProtocolItemAction(action: string | null | undefined): ProtocolItemActionEnum | undefined {
  if (!action) return undefined;
  
  const normalized = action.toLowerCase();
  
  switch (normalized) {
    case 'continuous':
      return ProtocolItemActionEnum.Continuous;
    case 'discrete':
      return ProtocolItemActionEnum.Discrete;
    default:
      return undefined;
  }
}

/**
 * Maps a mobile display mode string to the core enum.
 */
export function mapDisplayMode(mode: string | null | undefined): DisplayModeEnum | undefined {
  if (!mode) return undefined;
  
  const normalized = mode.toLowerCase();
  
  switch (normalized) {
    case 'normal':
      return DisplayModeEnum.Normal;
    case 'background':
      return DisplayModeEnum.Background;
    case 'frieze':
      return DisplayModeEnum.Frieze;
    case 'verticalline':
      return DisplayModeEnum.VerticalLine;
    default:
      return undefined;
  }
}

/**
 * Maps a mobile background pattern string to the core enum.
 */
export function mapBackgroundPattern(pattern: string | null | undefined): BackgroundPatternEnum | undefined {
  if (!pattern) return undefined;
  
  const normalized = pattern.toLowerCase();
  
  switch (normalized) {
    case 'solid':
      return BackgroundPatternEnum.Solid;
    case 'horizontal':
      return BackgroundPatternEnum.Horizontal;
    case 'vertical':
      return BackgroundPatternEnum.Vertical;
    case 'diagonal':
      return BackgroundPatternEnum.Diagonal;
    case 'grid':
      return BackgroundPatternEnum.Grid;
    case 'dots':
      return BackgroundPatternEnum.Dots;
    default:
      return undefined;
  }
}

/**
 * Maps a mobile observation mode string to the core enum.
 */
export function mapObservationMode(mode: string | null | undefined): ObservationModeEnum | undefined {
  if (!mode) return undefined;
  
  const normalized = mode.toLowerCase();
  
  switch (normalized) {
    case 'calendar':
      return ObservationModeEnum.Calendar;
    case 'chronometer':
      return ObservationModeEnum.Chronometer;
    default:
      return undefined;
  }
}

const CHRONOMETER_MODE_WINDOW_MS = 10 * 365 * 24 * 60 * 60 * 1000;

/**
 * Mode réel d'une chronique mobile. D'anciennes versions du mobile écrivaient
 * des dates réelles dans des chroniques au chronomètre : elles se lisent en
 * dates. Sans relevé, le mode enregistré fait foi.
 */
export function inferObservationModeFromMobileReadings(
  mode: string | null | undefined,
  readings: ReadonlyArray<Pick<IMobileReading, 'date'>>
): ObservationModeEnum | undefined {
  const mappedMode = mapObservationMode(mode);

  if (mappedMode !== ObservationModeEnum.Chronometer) {
    return mappedMode;
  }

  const readingTimes = readings
    .map((reading) => new Date(reading.date).getTime())
    .filter((time) => Number.isFinite(time));

  if (readingTimes.length === 0) {
    return mappedMode;
  }

  const looksLikeChronometerTime = readingTimes.every(
    (time) => Math.abs(time - EXCHANGE_CHRONOMETER_ZERO_MS) <= CHRONOMETER_MODE_WINDOW_MS
  );

  return looksLikeChronometerTime
    ? ObservationModeEnum.Chronometer
    : ObservationModeEnum.Calendar;
}

// ============================================================================
// Mobile data structure interfaces (for type safety in conversion)
// ============================================================================

/**
 * Mobile reading entity (from SQLite)
 */
export interface IMobileReading {
  id: number;
  observation_id?: number;
  type: string;
  name?: string | null;
  description?: string | null;
  date: string; // ISO string
}

/**
 * Mobile protocol item entity (from SQLite)
 */
export interface IMobileProtocolItem {
  id: number;
  protocol_id?: number;
  parent_id?: number | null;
  name: string;
  description?: string | null;
  type: string; // 'category' | 'observable'
  color?: string | null;
  action?: string | null;
  display_mode?: string | null;
  background_pattern?: string | null;
  sort_order?: number;
  meta?: Record<string, unknown> | null;
  children?: IMobileProtocolItem[];
}

/**
 * Mobile observation entity (from SQLite)
 */
export interface IMobileObservation {
  id: number;
  name: string;
  description?: string | null;
  type?: string;
  mode?: string; // 'Calendar' | 'Chronometer'
  video_path?: string | null;
  meta?: Record<string, unknown> | null;
  createdAt?: string;
  updatedAt?: string;
}

// ============================================================================
// Full conversion functions
// ============================================================================

/**
 * Converts mobile readings to core IReading format.
 */
export function convertMobileReadings(readings: IMobileReading[]): IReading[] {
  return readings.map((r) => ({
    id: r.id,
    name: r.name || undefined,
    description: r.description || undefined,
    type: mapReadingType(r.type),
    dateTime: new Date(r.date),
  }));
}

/**
 * Converts mobile protocol items to core IProtocolItem format.
 */
export function convertMobileProtocolItems(items: IMobileProtocolItem[]): IProtocolItem[] {
  return items.map((item) => {
    const meta = item.meta ?? undefined;
    const strokeWidth =
      typeof meta?.[MOBILE_GRAPH_STROKE_WIDTH_META_KEY] === 'number'
        ? (meta[MOBILE_GRAPH_STROKE_WIDTH_META_KEY] as number)
        : undefined;
    const rawSupportCategoryId = meta?.[MOBILE_GRAPH_SUPPORT_CATEGORY_ID_META_KEY];
    const supportCategoryId =
      typeof rawSupportCategoryId === 'string' && rawSupportCategoryId.length > 0
        ? rawSupportCategoryId
        : typeof rawSupportCategoryId === 'number' && Number.isFinite(rawSupportCategoryId)
          ? String(rawSupportCategoryId)
          : undefined;

    const extras = readMobileGraphExtras(meta);

    const graphPreferences: IGraphPreferences | undefined =
      item.display_mode ||
      item.background_pattern ||
      item.color ||
      strokeWidth !== undefined ||
      supportCategoryId ||
      Object.keys(extras).length > 0
        ? {
            displayMode: mapDisplayMode(item.display_mode),
            backgroundPattern: mapBackgroundPattern(item.background_pattern),
            color: item.color || undefined,
            strokeWidth,
            supportCategoryId,
            ...extras,
          }
        : undefined;

    const converted: IProtocolItem = {
      id: String(item.id),
      name: item.name,
      ...(item.description ? { description: item.description } : {}),
      type: mapProtocolItemType(item.type),
      action: mapProtocolItemAction(item.action),
      graphPreferences,
    };

    // meta porte des options génériques (groupe, fin explicite, rôle de
    // l'observable de fin, position…) : la transmettre telle quelle.
    if (item.meta && typeof item.meta === 'object') {
      converted.meta = { ...item.meta };
    }

    // Recursively convert children
    if (item.children && item.children.length > 0) {
      converted.children = convertMobileProtocolItems(item.children);
    }

    return converted;
  });
}

/**
 * Converts mobile observation + protocol + readings to a complete core IObservation.
 * This is the main entry point for mobile → core conversion.
 * 
 * @example
 * const observation = convertMobileObservation(
 *   mobileChronicle,
 *   mobileProtocolItems,
 *   mobileReadings
 * );
 * pixiApp.setData(observation);
 */
export function convertMobileObservation(
  observation: IMobileObservation,
  protocolItems: IMobileProtocolItem[],
  readings: IMobileReading[]
): IObservation {
  const protocol: IProtocol = {
    id: observation.id,
    name: observation.name,
    items: convertMobileProtocolItems(protocolItems),
  };

  return {
    id: observation.id,
    name: observation.name,
    description: observation.description || undefined,
    type: ObservationType.Normal,
    mode: inferObservationModeFromMobileReadings(observation.mode, readings),
    ...(observation.video_path ? { videoPath: observation.video_path } : {}),
    meta: observation.meta ?? undefined,
    protocol,
    readings: convertMobileReadings(readings),
  };
}

