/**
 * Historique des actions d'une chronique ouverte : une pile, un curseur, et de
 * quoi annuler ou rétablir une action sans écraser une modification faite ailleurs.
 */
import type { IReading } from '../types';
import { getReadingTimeMs } from '../utils/reading-order';
import { getReadingRef } from '../utils/state-ranges';
import {
  HISTORY_LIMIT,
  type HistoryDirection,
  type HistoryEntry,
  type HistoryState,
  type HistoryStep,
  type ReadingBatchOperation,
  type ReadingSnapshot,
} from './types';

export function createHistory(): HistoryState {
  return { entries: [], cursor: 0, aliases: {} };
}

export function canUndo(state: HistoryState): boolean {
  return state.cursor > 0;
}

export function canRedo(state: HistoryState): boolean {
  return state.cursor < state.entries.length;
}

/** Ajoute une action faite. Les actions rétablissables sont perdues ; au-delà du plafond, les plus anciennes tombent. */
export function pushHistory(state: HistoryState, entry: HistoryEntry, limit: number = HISTORY_LIMIT): HistoryState {
  const entries = [...state.entries.slice(0, state.cursor), entry];
  const kept = entries.slice(Math.max(0, entries.length - limit));
  return { entries: kept, cursor: kept.length, aliases: state.aliases };
}

function indexReadings(readings: readonly IReading[]): Map<string, IReading> {
  const byRef = new Map<string, IReading>();
  readings.forEach((reading, index) => {
    byRef.set(getReadingRef(reading, index), reading);
    if (reading.tempId) byRef.set(`tmp:${reading.tempId}`, reading);
  });
  return byRef;
}

function snapshotReading(ref: string, reading: IReading): ReadingSnapshot {
  return {
    ref,
    type: reading.type,
    name: reading.name ?? null,
    ms: getReadingTimeMs(reading),
    description: reading.description ?? null,
    sortOrder: reading.sortOrder ?? null,
  };
}

/**
 * Relevés touchés par un lot, avant et après. `before` : tous les relevés avant
 * l'écriture ; `createdRefs` : référence réelle de chaque relevé créé, par clé.
 * Une référence introuvable est une erreur d'appel : l'action ne serait pas annulable.
 */
export function buildReadingsChange(
  before: readonly IReading[],
  operations: readonly ReadingBatchOperation[],
  createdRefs: Record<string, string>,
): { before: ReadingSnapshot[]; after: ReadingSnapshot[] } {
  const byRef = indexReadings(before);
  const touched = new Map<string, ReadingSnapshot>();
  const after = new Map<string, ReadingSnapshot>();
  for (const operation of operations) {
    if (operation.type === 'create') {
      const ref = createdRefs[operation.key];
      if (!ref) throw new RangeError(`Missing created reading: ${operation.key}`);
      const { type, name, dateTime, description = null, sortOrder = null } = operation.reading;
      after.set(ref, { ref, type, name, ms: dateTime.getTime(), description, sortOrder });
      continue;
    }
    const ref = operation.readingId;
    const reading = byRef.get(ref);
    if (!reading) throw new RangeError(`Unknown reading: ${ref}`);
    const initial = touched.get(ref) ?? snapshotReading(ref, reading);
    touched.set(ref, initial);
    if (operation.type === 'delete') {
      after.delete(ref);
      continue;
    }
    const { name, dateTime, description, sortOrder } = operation.patch;
    const current = after.get(ref) ?? initial;
    after.set(ref, {
      ...current,
      ...(name !== undefined ? { name } : {}),
      ...(dateTime ? { ms: dateTime.getTime() } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(sortOrder !== undefined ? { sortOrder } : {}),
    });
  }
  return { before: [...touched.values()], after: [...after.values()] };
}

/**
 * Vrai si le relevé a le contenu attendu. L'ordre n'en fait pas partie : il peut
 * être renuméroté sans que personne ait modifié le relevé.
 */
function hasExpectedContent(reading: IReading, expected: ReadingSnapshot): boolean {
  return reading.type === expected.type &&
    (reading.name ?? null) === expected.name &&
    getReadingTimeMs(reading) === expected.ms &&
    (reading.description || null) === (expected.description || null);
}

/** Remet un relevé dans l'état voulu, `null` si rien ne diffère. */
function restoreContent(readingId: string, from: ReadingSnapshot, to: ReadingSnapshot): ReadingBatchOperation | null {
  const patch = {
    ...(from.name !== to.name ? { name: to.name ?? '' } : {}),
    ...(from.ms !== to.ms ? { dateTime: new Date(to.ms) } : {}),
    ...(from.description !== to.description ? { description: to.description } : {}),
    ...(from.sortOrder !== to.sortOrder ? { sortOrder: to.sortOrder } : {}),
  };
  return Object.keys(patch).length > 0 ? { type: 'update', readingId, patch } : null;
}

/**
 * Clés de `meta` à réécrire. Une clé absente de l'état voulu est rendue à
 * `null` : l'API fusionne `meta` clé par clé et ne sait pas en supprimer une.
 */
function buildMetaPatch(from: Record<string, unknown>, to: Record<string, unknown>): Record<string, unknown> {
  const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  return Object.fromEntries([...keys].map((key) => [key, to[key] ?? null]));
}

/**
 * Lot qui annule la dernière action faite, ou rétablit la dernière annulée.
 * Refusé (`stale`) si un relevé concerné n'a plus le contenu laissé par
 * l'historique : il a été modifié ailleurs, rien n'est écrasé.
 * La clé d'un relevé recréé est sa référence d'origine, attendue ensuite par
 * `commitHistoryStep`.
 */
export function planHistoryStep(
  state: HistoryState,
  direction: HistoryDirection,
  current: readonly IReading[],
): HistoryStep {
  const undo = direction === 'undo';
  const entry = state.entries[undo ? state.cursor - 1 : state.cursor];
  if (!entry) return { ok: false, reason: 'empty' };

  const readings = entry.readings ?? { before: [], after: [] };
  const expected = undo ? readings.after : readings.before;
  const wanted = undo ? readings.before : readings.after;
  const byRef = indexReadings(current);
  const resolve = (ref: string) => state.aliases[ref] ?? ref;
  const expectedByRef = new Map(expected.map((snapshot) => [snapshot.ref, snapshot]));
  const wantedRefs = new Set(wanted.map((snapshot) => snapshot.ref));

  for (const snapshot of expected) {
    const reading = byRef.get(resolve(snapshot.ref));
    if (!reading || !hasExpectedContent(reading, snapshot)) return { ok: false, reason: 'stale' };
  }

  const deletes = expected
    .filter((snapshot) => !wantedRefs.has(snapshot.ref))
    .map((snapshot): ReadingBatchOperation => ({ type: 'delete', readingId: resolve(snapshot.ref) }));
  const updates: ReadingBatchOperation[] = [];
  const creates: ReadingBatchOperation[] = [];
  for (const snapshot of wanted) {
    const from = expectedByRef.get(snapshot.ref);
    if (from) {
      const update = restoreContent(resolve(snapshot.ref), from, snapshot);
      if (update) updates.push(update);
      continue;
    }
    if (byRef.has(resolve(snapshot.ref))) return { ok: false, reason: 'stale' };
    const { ref, type, name, ms, description, sortOrder } = snapshot;
    creates.push({ type: 'create', key: ref, reading: { type, name, dateTime: new Date(ms), description, sortOrder } });
  }

  const metaPatch = entry.meta
    ? undo ? buildMetaPatch(entry.meta.after, entry.meta.before) : buildMetaPatch(entry.meta.before, entry.meta.after)
    : null;
  return { ok: true, operations: [...deletes, ...updates, ...creates], metaPatch, entry };
}

/**
 * Enregistre qu'un pas planifié a été écrit. Un relevé recréé porte une nouvelle
 * référence : toutes celles qui désignaient ce relevé la suivent.
 */
export function commitHistoryStep(
  state: HistoryState,
  direction: HistoryDirection,
  createdRefs: Record<string, string>,
): HistoryState {
  const aliases = { ...state.aliases };
  for (const [origin, created] of Object.entries(createdRefs)) {
    const previous = aliases[origin] ?? origin;
    for (const ref of Object.keys(aliases)) {
      if (aliases[ref] === previous) aliases[ref] = created;
    }
    aliases[origin] = created;
    aliases[previous] = created;
  }
  const cursor = state.cursor + (direction === 'undo' ? -1 : 1);
  return { entries: state.entries, cursor: Math.min(state.entries.length, Math.max(0, cursor)), aliases };
}
