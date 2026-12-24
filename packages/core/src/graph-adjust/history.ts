/**
 * Historique des actions d'une chronique ouverte : une pile, un curseur, et de
 * quoi annuler ou rétablir une action sans écraser une modification faite ailleurs.
 */
import type { IReading } from '../types';
import { normalizeReadingName } from '../utils/reading-name';
import { compareReadingsByTime, getReadingTimeMs } from '../utils/reading-order';
import { assignSortOrders, mergeOrders } from '../utils/simultaneous-order';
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

/** Références des relevés de chaque instant, dans l'ordre. */
function indexInstants(readings: ReadonlyArray<{ ref: string; reading: IReading }>): Map<number, string[]> {
  const byMs = new Map<number, string[]>();
  for (const { ref, reading } of [...readings].sort((a, b) => compareReadingsByTime(a.reading, b.reading))) {
    const ms = getReadingTimeMs(reading);
    const refs = byMs.get(ms);
    if (refs) refs.push(ref);
    else byMs.set(ms, [ref]);
  }
  return byMs;
}

const withRefs = (readings: readonly IReading[]) =>
  readings.map((reading, index) => ({ ref: getReadingRef(reading, index), reading }));

type SnapshotContent = Omit<ReadingSnapshot, 'simultaneous'>;

function snapshotReading(ref: string, reading: IReading): SnapshotContent {
  return {
    ref,
    type: reading.type,
    name: normalizeReadingName(reading.name),
    ms: getReadingTimeMs(reading),
    description: reading.description ?? null,
    sortOrder: reading.sortOrder ?? null,
  };
}

/** Relevés après le lot, d'après les seules opérations. */
function simulateWrite(
  before: readonly IReading[],
  after: ReadonlyMap<string, SnapshotContent>,
  touched: ReadonlyMap<string, SnapshotContent>,
): Array<{ ref: string; reading: IReading }> {
  const untouched = withRefs(before)
    .filter(({ ref, reading }) => !touched.has(ref) && !touched.has(`tmp:${reading.tempId}`));
  const written = [...after.values()].map(({ ref, type, ms, sortOrder }) => ({
    ref,
    reading: {
      id: ref.startsWith('id:') ? Number(ref.slice(3)) : undefined,
      type: type as IReading['type'],
      dateTime: new Date(ms),
      sortOrder,
    },
  }));
  return [...untouched, ...written];
}

/**
 * Relevés touchés par un lot, avant et après. `before` : tous les relevés avant
 * l'écriture ; `createdRefs` : référence réelle de chaque relevé créé, par clé ;
 * `written` : tous les relevés après l'écriture, pour connaître leur ordre exact
 * au même instant (sans eux, il est déduit des opérations).
 * Une référence introuvable est une erreur d'appel : l'action ne serait pas annulable.
 */
export function buildReadingsChange(
  before: readonly IReading[],
  operations: readonly ReadingBatchOperation[],
  createdRefs: Record<string, string>,
  written?: readonly IReading[],
): { before: ReadingSnapshot[]; after: ReadingSnapshot[] } {
  const byRef = indexReadings(before);
  const touched = new Map<string, SnapshotContent>();
  const after = new Map<string, SnapshotContent>();
  for (const operation of operations) {
    if (operation.type === 'create') {
      const ref = createdRefs[operation.key];
      if (!ref) throw new RangeError(`Missing created reading: ${operation.key}`);
      const { type, name, dateTime, description = null, sortOrder = null } = operation.reading;
      after.set(ref, { ref, type, name: normalizeReadingName(name), ms: dateTime.getTime(), description, sortOrder });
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
      ...(name !== undefined ? { name: normalizeReadingName(name) } : {}),
      ...(dateTime ? { ms: dateTime.getTime() } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(sortOrder !== undefined ? { sortOrder } : {}),
    });
  }
  const placed = (snapshots: ReadonlyMap<string, SnapshotContent>, instants: ReadonlyMap<number, string[]>) =>
    [...snapshots.values()].map((snapshot): ReadingSnapshot =>
      ({ ...snapshot, simultaneous: instants.get(snapshot.ms) ?? [snapshot.ref] }));
  return {
    before: placed(touched, indexInstants(withRefs(before))),
    after: placed(after, indexInstants(written ? withRefs(written) : simulateWrite(before, after, touched))),
  };
}

/**
 * Vrai si le relevé a le contenu attendu. L'ordre n'en fait pas partie : il peut
 * être renuméroté sans que personne ait modifié le relevé.
 */
function hasExpectedContent(reading: IReading, expected: ReadingSnapshot): boolean {
  return reading.type === expected.type &&
    normalizeReadingName(reading.name) === expected.name &&
    getReadingTimeMs(reading) === expected.ms &&
    (reading.description || null) === (expected.description || null);
}

type UpdatePatch = Extract<ReadingBatchOperation, { type: 'update' }>['patch'];

/** Ce qui remet un relevé dans l'état voulu. `planArrivals` remplace `sortOrder` quand l'instant est partagé. */
function contentPatch(from: ReadingSnapshot, to: ReadingSnapshot): UpdatePatch {
  return {
    ...(from.name !== to.name ? { name: to.name ?? '' } : {}),
    ...(from.ms !== to.ms ? { dateTime: new Date(to.ms) } : {}),
    ...(from.description !== to.description ? { description: to.description } : {}),
    ...(from.sortOrder !== to.sortOrder ? { sortOrder: to.sortOrder } : {}),
  };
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
 * `sortOrder` à écrire, par référence courante, pour que chaque relevé de
 * `arrivals` retrouve sa place parmi ceux de son instant. Rien pour un relevé
 * seul à son instant.
 */
function planArrivals(
  current: readonly IReading[],
  deleted: ReadonlySet<string>,
  arrivals: ReadonlyMap<string, ReadingSnapshot>,
  resolve: (ref: string) => string,
): Map<string, number> {
  const staying = withRefs(current).filter(({ ref }) => !deleted.has(ref) && !arrivals.has(ref));
  const stayingByMs = indexInstants(staying);
  const readingByRef = new Map(staying.map(({ ref, reading }) => [ref, reading]));

  const arrivalsByMs = new Map<number, string[]>();
  for (const [ref, { ms }] of arrivals) arrivalsByMs.set(ms, [...(arrivalsByMs.get(ms) ?? []), ref]);
  const sortOrders = new Map<string, number>();
  for (const [ms, arriving] of arrivalsByMs) {
    const present = [...(stayingByMs.get(ms) ?? []), ...arriving];
    if (present.length < 2) continue;
    const { simultaneous } = arrivals.get(arriving[0]) as ReadingSnapshot;
    const ordered = mergeOrders(simultaneous.map(resolve), present).map((key) => {
      const reading = readingByRef.get(key);
      return {
        key,
        type: reading?.type ?? (arrivals.get(key) as ReadingSnapshot).type,
        current: reading ? { sortOrder: reading.sortOrder ?? null, id: reading.id ?? null } : null,
      };
    });
    for (const [ref, sortOrder] of assignSortOrders(ordered)) sortOrders.set(ref, sortOrder);
  }
  return sortOrders;
}

/**
 * Lot qui annule la dernière action faite, ou rétablit la dernière annulée.
 * Refusé (`stale`) si un relevé concerné n'a plus le contenu laissé par
 * l'historique : il a été modifié ailleurs, rien n'est écrasé.
 * La clé d'un relevé recréé est sa référence d'origine, attendue ensuite par
 * `commitHistoryStep`. Un relevé qui revient à un instant partagé y retrouve sa
 * place : le lot peut donner un `sortOrder` à ses voisins.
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
  const refs = new Map(withRefs(current).map(({ ref, reading }) => [reading, ref]));
  /** Référence courante d'un relevé, une seule par relevé même s'il est connu sous `tmp:` et `id:`. */
  const resolve = (ref: string): string => {
    const target = state.aliases[ref] ?? ref;
    const reading = byRef.get(target);
    return (reading && refs.get(reading)) ?? target;
  };
  const expectedByRef = new Map(expected.map((snapshot) => [snapshot.ref, snapshot]));
  const wantedRefs = new Set(wanted.map((snapshot) => snapshot.ref));

  for (const snapshot of expected) {
    const reading = byRef.get(resolve(snapshot.ref));
    if (!reading || !hasExpectedContent(reading, snapshot)) return { ok: false, reason: 'stale' };
  }

  const deletes = expected.filter((snapshot) => !wantedRefs.has(snapshot.ref)).map((snapshot) => resolve(snapshot.ref));
  const patches = new Map<string, UpdatePatch>();
  const creates = new Map<string, ReadingSnapshot>();
  /** Relevés à placer parmi ceux de leur instant. */
  const arrivals = new Map<string, ReadingSnapshot>();
  for (const snapshot of wanted) {
    const ref = resolve(snapshot.ref);
    const from = expectedByRef.get(snapshot.ref);
    if (!from) {
      if (byRef.has(ref)) return { ok: false, reason: 'stale' };
      creates.set(ref, snapshot);
      arrivals.set(ref, snapshot);
      continue;
    }
    const patch = contentPatch(from, snapshot);
    if (Object.keys(patch).length === 0) continue;
    patches.set(ref, patch);
    if (patch.dateTime || patch.sortOrder !== undefined) arrivals.set(ref, snapshot);
  }

  const sortOrders = planArrivals(current, new Set(deletes), arrivals, resolve);
  for (const [ref, sortOrder] of sortOrders) {
    if (!creates.has(ref)) patches.set(ref, { ...patches.get(ref), sortOrder });
  }
  const operations: ReadingBatchOperation[] = [
    ...deletes.map((readingId): ReadingBatchOperation => ({ type: 'delete', readingId })),
    ...[...patches].map(([readingId, patch]): ReadingBatchOperation => ({ type: 'update', readingId, patch })),
    ...[...creates].map(([ref, snapshot]): ReadingBatchOperation => {
      const { ref: key, type, name, ms, description } = snapshot;
      const sortOrder = sortOrders.get(ref) ?? snapshot.sortOrder;
      return { type: 'create', key, reading: { type, name, dateTime: new Date(ms), description, sortOrder } };
    }),
  ];

  const metaPatch = entry.meta
    ? undo ? buildMetaPatch(entry.meta.after, entry.meta.before) : buildMetaPatch(entry.meta.before, entry.meta.after)
    : null;
  return { ok: true, operations, metaPatch, entry };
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

/**
 * Fait suivre à l'historique un relevé dont la référence change sans passer par
 * lui : `{ 'tmp:k': 'id:50' }`. L'interface l'appelle quand un relevé reçoit son
 * identifiant (retour de synchronisation), avant de planifier un pas ; sans quoi
 * une action faite sous `tmp:k` ne serait plus annulable une fois le relevé
 * supprimé puis recréé. Redonner la même correspondance ne change rien.
 */
export function aliasHistoryRefs(state: HistoryState, mapping: Record<string, string>): HistoryState {
  const aliases = { ...state.aliases };
  for (const [from, to] of Object.entries(mapping)) {
    const target = aliases[to] ?? to;
    for (const ref of Object.keys(aliases)) {
      if (aliases[ref] === from) aliases[ref] = target;
    }
    aliases[from] = target;
  }
  return { ...state, aliases };
}
