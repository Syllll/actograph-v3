import { ReadingTypeEnum } from '../enums';
import type { IReading } from '../types';
import { isRecord } from '../utils/is-record';
import { normalizeReadingName } from '../utils/reading-name';
import { getReadingTimeMs, sortReadingsByTime } from '../utils/reading-order';
import {
  ORIGINAL_READINGS_META_KEY,
  ORIGINAL_READINGS_VERSION,
  type OriginalReading,
  type OriginalReadingsSnapshot,
} from './types';

/** Ligne enregistrée : `[type, index du nom ou null, ms, description, rang]`. */
type StoredRow = [string, number | null, number, string | null, number | null];

const READING_TYPES: readonly unknown[] = Object.values(ReadingTypeEnum);

function isValidInstant(ms: unknown): ms is number {
  return typeof ms === 'number' && Number.isFinite(new Date(ms).getTime());
}

/**
 * Valeur de `meta.originalReadings` : la copie de tous les relevés, dans une
 * seule chaîne compacte et dans leur ordre : le rang d'un relevé y remplace
 * `sortOrder ?? id`, que l'identifiant d'un relevé recréé fausserait. Un relevé
 * dont la date est illisible n'a pas de place dans le temps : il n'est pas copié,
 * et « Rétablir » n'y touche pas.
 */
export function freezeOriginalReadings(readings: readonly IReading[], now: Date): Record<string, unknown> {
  const nameIndexes = new Map<string, number>();
  const rows: StoredRow[] = [];
  for (const reading of sortReadingsByTime(readings)) {
    const name = normalizeReadingName(reading.name);
    let nameIndex: number | null = null;
    if (name !== null) {
      nameIndex = nameIndexes.get(name) ?? nameIndexes.size;
      nameIndexes.set(name, nameIndex);
    }
    rows.push([reading.type, nameIndex, getReadingTimeMs(reading), reading.description || null, rows.length]);
  }
  return {
    v: ORIGINAL_READINGS_VERSION,
    frozenAt: now.toISOString(),
    count: rows.length,
    readings: JSON.stringify({ names: [...nameIndexes.keys()], rows }),
  };
}

function parseRow(row: unknown, names: readonly unknown[]): OriginalReading | null {
  if (!Array.isArray(row)) return null;
  const [type, nameIndex, ms, description = null, sortOrder = null] = row as unknown[];
  if (!READING_TYPES.includes(type) || !isValidInstant(ms)) return null;
  const name = nameIndex === null ? null : names[nameIndex as number];
  if (name !== null && typeof name !== 'string') return null;
  if (description !== null && typeof description !== 'string') return null;
  if (sortOrder !== null && typeof sortOrder !== 'number') return null;
  return { type: type as string, name: normalizeReadingName(name), ms, description, sortOrder };
}

function parseReadings(text: string): OriginalReading[] | null {
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(content) || !Array.isArray(content.names) || !Array.isArray(content.rows)) return null;
  const names: unknown[] = content.names;
  const readings: OriginalReading[] = [];
  for (const row of content.rows as unknown[]) {
    const reading = parseRow(row, names);
    if (!reading) return null;
    readings.push(reading);
  }
  return readings;
}

/**
 * Copie enregistrée dans `meta`, ou `null` si elle est absente ou invalide.
 * Une seule ligne illisible, ou un compte qui ne tombe pas juste, invalide
 * toute la copie : rétablir une copie partielle effacerait des relevés.
 */
export function readOriginalReadings(meta: unknown): OriginalReadingsSnapshot | null {
  const stored = isRecord(meta) ? meta[ORIGINAL_READINGS_META_KEY] : undefined;
  if (!isRecord(stored) || stored.v !== ORIGINAL_READINGS_VERSION) return null;
  if (typeof stored.frozenAt !== 'string' || typeof stored.readings !== 'string') return null;
  const frozenAt = new Date(stored.frozenAt);
  if (!Number.isFinite(frozenAt.getTime())) return null;
  const readings = parseReadings(stored.readings);
  return readings && readings.length === stored.count ? { frozenAt, readings } : null;
}

/** `meta` sans la copie des relevés d'origine (listes de chroniques). L'objet reçu n'est pas modifié. */
export function stripOriginalReadings<T extends Record<string, unknown> | null | undefined>(meta: T): T {
  if (!isRecord(meta) || !(ORIGINAL_READINGS_META_KEY in meta)) return meta;
  const rest: Record<string, unknown> = { ...meta };
  delete rest[ORIGINAL_READINGS_META_KEY];
  return rest as T;
}
