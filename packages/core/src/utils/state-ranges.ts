/**
 * Plages d'états ↔ relevés, sans dépendance à l'interface.
 *
 * Un état est un relevé `DATA` à sa date de début. Il se termine au relevé
 * suivant de sa catégorie (état suivant : `next`, ou observable de fin
 * explicite : `explicit`), sinon au premier STOP qui le suit (`stop`), sinon il
 * reste ouvert (`open`). Seules les catégories continues ont des plages.
 *
 * `planRangeEdit` et `planRangeDelete` calculent les opérations de relevés qui
 * réalisent une plage voulue. Elles n'écrivent rien : quand d'autres plages
 * seraient modifiées, elles renvoient les conflits et l'ajustement proposé,
 * avec un aperçu avant et après, et l'appelant décide.
 */
import { ProtocolItemActionEnum, ProtocolItemTypeEnum, ReadingTypeEnum } from '../enums';
import type { IProtocolItem } from '../types/protocol.types';
import type { IReading } from '../types/reading.types';
import { getCategoryGroup, getStateEndObservable, isStateEndObservable } from './observation-graph-meta';
import { compareReadingsByTime, compareStateEndFlags, getReadingTimeMs } from './reading-order';

export type RangeEndKind = 'next' | 'explicit' | 'stop' | 'open';

export interface StateRange {
  /** Identifiant de la plage : celui de son relevé de début. */
  id: string;
  categoryId: string;
  categoryName: string;
  observableName: string;
  start: Date;
  /** `null` : plage ouverte. */
  end: Date | null;
  startReadingId: string;
  /** Relevé qui termine la plage (état suivant, fin explicite ou STOP), `null` si ouverte. */
  endReadingId: string | null;
  endKind: RangeEndKind;
}

export interface CategoryStateRanges {
  categoryId: string;
  categoryName: string;
  /** Groupe de la catégorie (`meta.group`), `null` hors groupe. */
  group: string | null;
  /** Nom de l'observable de fin explicite, `null` si la catégorie n'en a pas. */
  stateEndObservableName: string | null;
  /** Observables d'état, dans l'ordre du protocole (sans l'observable de fin). */
  observableNames: string[];
  /** Plages dans l'ordre chronologique. */
  ranges: StateRange[];
  /** Relevés de fin qui ne terminent aucun état (fin après une fin, fin avant tout état). */
  strayEnds: Array<{ readingId: string; at: Date }>;
}

export interface StateRanges {
  categories: CategoryStateRanges[];
  /** Relevés STOP, dans l'ordre chronologique. */
  stops: Array<{ readingId: string; at: Date }>;
}

/** Plage voulue : ajout (`rangeId` absent) ou modification d'une plage existante. */
export interface RangeEdit {
  rangeId?: string | null;
  categoryId: string;
  observableName: string;
  start: Date;
  /** `null` : sans fin, la plage dure jusqu'à l'état suivant, au STOP, ou reste ouverte. */
  end: Date | null;
}

export type RangeOperation =
  | { type: 'create'; categoryId: string; role: 'state' | 'end'; name: string; dateTime: Date }
  | { type: 'update'; readingId: string; name?: string; dateTime?: Date }
  | { type: 'delete'; readingId: string };

export type RangeEditErrorCode =
  | 'unknown-category'
  | 'unknown-range'
  | 'unknown-observable'
  | 'invalid-dates'
  | 'empty-range'
  | 'crosses-stop'
  | 'explicit-end-required';

export interface RangeEditError {
  code: RangeEditErrorCode;
  categoryId?: string;
}

export interface RangeAdjustment {
  /**
   * `shorten` : des plages voisines sont raccourcies ou retirées ;
   * `split` : une plage englobante est découpée en deux ;
   * `extend` : une plage voisine s'allonge (suppression sans fin explicite).
   */
  kind: 'shorten' | 'split' | 'extend';
  operations: RangeOperation[];
  /** Plages concernées, avant. */
  before: StateRange[];
  /** Les mêmes plages et la plage éditée, après. */
  after: StateRange[];
}

export interface RangeConflictPlan {
  ok: false;
  kind: 'conflict';
  conflicts: StateRange[];
  /** Ajustement proposé par défaut. */
  adjustment: RangeAdjustment;
  /**
   * Autre ajustement possible quand une plage englobante est découpée : la
   * raccourcir seulement (elle ne reprend pas après la plage éditée).
   */
  alternative?: RangeAdjustment;
}

export type RangeEditPlan =
  | { ok: true; operations: RangeOperation[]; after: StateRange[] }
  | RangeConflictPlan
  | { ok: false; kind: 'error'; error: RangeEditError };

/** Identifiant stable d'un relevé : `id:<id>`, sinon `tmp:<tempId>`, sinon sa position. */
export function getReadingRef(reading: Pick<IReading, 'id' | 'tempId'>, index?: number): string {
  if (reading.id !== undefined && reading.id !== null) return `id:${reading.id}`;
  if (reading.tempId) return `tmp:${reading.tempId}`;
  return `idx:${index ?? -1}`;
}

// ---------------------------------------------------------------------------
// Relevés → plages
// ---------------------------------------------------------------------------

interface Entry {
  ref: string;
  time: number;
  kind: 'state' | 'end';
  name: string;
  /** Rang d'origine, pour départager deux relevés au même instant. */
  order: number;
}

interface CategoryInfo {
  categoryId: string;
  categoryName: string;
  group: string | null;
  endName: string | null;
  observableNames: string[];
}

/** Vrai si la catégorie a des états : action continue, ou absente. */
export function isContinuousCategory(category: IProtocolItem): boolean {
  return !category.action || category.action === ProtocolItemActionEnum.Continuous;
}

function compareEntries(a: Entry, b: Entry): number {
  // Au même instant, une fin termine l'état précédent avant qu'un état commence
  // (règle partagée avec le graphe et les statistiques).
  return a.time - b.time || compareStateEndFlags(a.kind === 'end', b.kind === 'end') || a.order - b.order;
}

function buildCategoryRanges(
  info: CategoryInfo,
  entries: Entry[],
  stops: number[],
  stopRefs: string[],
): Pick<CategoryStateRanges, 'ranges' | 'strayEnds'> {
  const sorted = [...entries].sort(compareEntries);
  const ranges: StateRange[] = [];
  const strayEnds: CategoryStateRanges['strayEnds'] = [];
  let open = false;
  for (let index = 0; index < sorted.length; index += 1) {
    const entry = sorted[index];
    if (entry.kind === 'end') {
      if (!open) strayEnds.push({ readingId: entry.ref, at: new Date(entry.time) });
      open = false;
      continue;
    }
    const next = sorted[index + 1];
    const stopIndex = stops.findIndex((stop) => stop > entry.time);
    const stop = stopIndex >= 0 ? stops[stopIndex] : undefined;
    let end: number | null = null;
    let endReadingId: string | null = null;
    let endKind: RangeEndKind = 'open';
    if (stop !== undefined && (!next || stop < next.time)) {
      end = stop;
      endReadingId = stopRefs[stopIndex] ?? null;
      endKind = 'stop';
    } else if (next) {
      end = next.time;
      endReadingId = next.ref;
      endKind = next.kind === 'end' ? 'explicit' : 'next';
    }
    // Une fin placée après un STOP ne termine plus rien.
    open = endKind === 'next' || endKind === 'explicit';
    if (endKind === 'stop') open = false;
    ranges.push({
      id: entry.ref,
      categoryId: info.categoryId,
      categoryName: info.categoryName,
      observableName: entry.name,
      start: new Date(entry.time),
      end: end === null ? null : new Date(end),
      startReadingId: entry.ref,
      endReadingId,
      endKind,
    });
  }
  return { ranges, strayEnds };
}

function categoryInfo(category: IProtocolItem): CategoryInfo {
  const endObservable = getStateEndObservable(category);
  return {
    categoryId: category.id,
    categoryName: category.name || '',
    group: getCategoryGroup(category),
    endName: endObservable?.name || null,
    observableNames: (category.children || [])
      .filter((child) => child.type === ProtocolItemTypeEnum.Observable && !isStateEndObservable(child))
      .map((child) => child.name || '')
      .filter(Boolean),
  };
}

/**
 * Plages de chaque catégorie continue du protocole, dans l'ordre du protocole.
 * Les commentaires (`#…`) et les relevés qui ne désignent aucun observable de
 * la catégorie sont ignorés.
 */
export function readingsToRanges(
  readings: readonly IReading[],
  protocol: readonly IProtocolItem[],
): StateRanges {
  const indexed = readings
    .map((reading, index) => ({ reading, index, ref: getReadingRef(reading, index) }))
    .filter(({ reading }) => Number.isFinite(getReadingTimeMs(reading)))
    .sort((a, b) => compareReadingsByTime(a.reading, b.reading));
  const order = new Map(indexed.map((item, position) => [item.ref, position]));
  const stopItems = indexed.filter(({ reading }) => reading.type === ReadingTypeEnum.STOP);
  const stops = stopItems.map(({ reading }) => getReadingTimeMs(reading));
  const stopRefs = stopItems.map(({ ref }) => ref);

  const categories = protocol
    .filter((item) => item.type === ProtocolItemTypeEnum.Category && isContinuousCategory(item))
    .map((category): CategoryStateRanges => {
      const info = categoryInfo(category);
      const stateNames = new Set(info.observableNames);
      const entries: Entry[] = [];
      for (const { reading, ref } of indexed) {
        if (reading.type !== ReadingTypeEnum.DATA || !reading.name || reading.name.startsWith('#')) continue;
        const kind = reading.name === info.endName ? 'end' : stateNames.has(reading.name) ? 'state' : null;
        if (!kind) continue;
        entries.push({ ref, time: getReadingTimeMs(reading), kind, name: reading.name, order: order.get(ref) ?? 0 });
      }
      return {
        categoryId: info.categoryId,
        categoryName: info.categoryName,
        group: info.group,
        stateEndObservableName: info.endName,
        observableNames: info.observableNames,
        ...buildCategoryRanges(info, entries, stops, stopRefs),
      };
    });

  return {
    categories,
    stops: stopItems.map(({ reading, ref }) => ({ readingId: ref, at: new Date(getReadingTimeMs(reading)) })),
  };
}

// ---------------------------------------------------------------------------
// Planification
// ---------------------------------------------------------------------------

/** Intervalle voulu après l'édition. `end = null` : fin souple (état suivant, STOP ou ouverte). */
interface Piece {
  name: string;
  start: number;
  end: number | null;
  startRef: string | null;
  endRef: string | null;
}

function toInfo(category: CategoryStateRanges): CategoryInfo {
  return {
    categoryId: category.categoryId,
    categoryName: category.categoryName,
    group: category.group,
    endName: category.stateEndObservableName,
    observableNames: category.observableNames,
  };
}

/** Relevés de la catégorie reconstitués depuis ses plages (pour simuler un plan). */
function categoryEntries(category: CategoryStateRanges): Entry[] {
  const entries: Entry[] = [];
  let order = 0;
  for (const range of category.ranges) {
    entries.push({ ref: range.startReadingId, time: range.start.getTime(), kind: 'state', name: range.observableName, order: order++ });
    if (range.endKind === 'explicit' && range.endReadingId && range.end) {
      entries.push({
        ref: range.endReadingId,
        time: range.end.getTime(),
        kind: 'end',
        name: category.stateEndObservableName ?? '',
        order: order++,
      });
    }
  }
  for (const stray of category.strayEnds) {
    entries.push({ ref: stray.readingId, time: stray.at.getTime(), kind: 'end', name: category.stateEndObservableName ?? '', order: order++ });
  }
  return entries;
}

function applyOperations(category: CategoryStateRanges, entries: Entry[], operations: RangeOperation[]): Entry[] {
  const result = new Map(entries.map((entry) => [entry.ref, { ...entry }]));
  let order = entries.length;
  let created = 0;
  for (const operation of operations) {
    if (operation.type === 'delete') {
      result.delete(operation.readingId);
    } else if (operation.type === 'update') {
      const entry = result.get(operation.readingId);
      if (!entry) continue;
      if (operation.dateTime) entry.time = operation.dateTime.getTime();
      if (operation.name !== undefined) {
        entry.name = operation.name;
        entry.kind = operation.name === category.stateEndObservableName ? 'end' : 'state';
      }
    } else {
      const ref = `new:${created++}`;
      result.set(ref, { ref, time: operation.dateTime.getTime(), kind: operation.role, name: operation.name, order: order++ });
    }
  }
  return [...result.values()];
}

/** Plages de la catégorie après `operations` ; le n-ième relevé créé a la référence `new:n`. */
export function simulateRangeOperations(ranges: StateRanges, category: CategoryStateRanges, operations: RangeOperation[]): StateRange[] {
  const stops = ranges.stops.map((stop) => stop.at.getTime());
  const stopRefs = ranges.stops.map((stop) => stop.readingId);
  return buildCategoryRanges(toInfo(category), applyOperations(category, categoryEntries(category), operations), stops, stopRefs).ranges;
}

const INF = Number.POSITIVE_INFINITY;

function firstStopAfter(stops: number[], time: number): number | null {
  return stops.find((stop) => stop > time) ?? null;
}

/**
 * Transforme les intervalles voulus en opérations : relevés réutilisés quand
 * c'est possible (même identifiant, ou relevé libéré au même instant), créés
 * sinon ; tout relevé de la catégorie qui ne sert plus est supprimé.
 */
function synthesize(
  category: CategoryStateRanges,
  pieces: Piece[],
  stops: number[],
  extraDeletable: string[],
): { operations: RangeOperation[] } | { error: RangeEditError } {
  const sorted = [...pieces].sort((a, b) => a.start - b.start);
  const existing = new Map(categoryEntries(category).map((entry) => [entry.ref, entry]));
  const deletable = new Set<string>([
    ...category.ranges.map((range) => range.startReadingId),
    ...category.ranges.filter((range) => range.endKind === 'explicit' && range.endReadingId)
      .map((range) => range.endReadingId as string),
    ...extraDeletable,
  ]);

  interface Want { role: 'state' | 'end'; name: string; time: number; ref: string | null }
  const wants: Want[] = [];
  for (let index = 0; index < sorted.length; index += 1) {
    const piece = sorted[index];
    wants.push({ role: 'state', name: piece.name, time: piece.start, ref: piece.startRef });
    if (piece.end === null) continue;
    const next = sorted[index + 1];
    // Une fin déjà notée à cet instant reste en place, même devenue inutile.
    const keepsEnd = !!piece.endRef && existing.get(piece.endRef)?.time === piece.end;
    if (next && next.start === piece.end && !keepsEnd) continue;
    if (firstStopAfter(stops, piece.start) === piece.end) continue;
    if (!category.stateEndObservableName) {
      return { error: { code: 'explicit-end-required', categoryId: category.categoryId } };
    }
    wants.push({ role: 'end', name: category.stateEndObservableName, time: piece.end, ref: piece.endRef });
  }

  const used = new Set(wants.map((want) => want.ref).filter((ref): ref is string => !!ref && existing.has(ref)));
  // Relevés libérés, réutilisables à l'identique d'instant (évite supprimer + créer).
  const free = [...deletable].filter((ref) => !used.has(ref) && existing.has(ref));

  const updates: RangeOperation[] = [];
  const creates: RangeOperation[] = [];
  for (const want of wants) {
    let ref = want.ref && existing.has(want.ref) ? want.ref : null;
    if (!ref) {
      const reuseIndex = free.findIndex((candidate) => existing.get(candidate)?.time === want.time);
      if (reuseIndex >= 0) {
        ref = free[reuseIndex];
        free.splice(reuseIndex, 1);
        used.add(ref);
      }
    }
    if (!ref) {
      creates.push({ type: 'create', categoryId: category.categoryId, role: want.role, name: want.name, dateTime: new Date(want.time) });
      continue;
    }
    const current = existing.get(ref) as Entry;
    const patch: { name?: string; dateTime?: Date } = {};
    if (current.name !== want.name) patch.name = want.name;
    if (current.time !== want.time) patch.dateTime = new Date(want.time);
    if (patch.name !== undefined || patch.dateTime !== undefined) {
      updates.push({ type: 'update', readingId: ref, ...patch });
    }
  }
  const deletes: RangeOperation[] = [...deletable]
    .filter((ref) => !used.has(ref) && existing.has(ref))
    .map((readingId) => ({ type: 'delete', readingId }));
  return { operations: [...deletes, ...updates, ...creates] };
}

function sameExtent(a: StateRange, b: StateRange): boolean {
  return a.observableName === b.observableName &&
    a.start.getTime() === b.start.getTime() &&
    (a.end?.getTime() ?? null) === (b.end?.getTime() ?? null);
}

function overlaps(range: StateRange, start: number, end: number): boolean {
  const rangeEnd = range.end?.getTime() ?? INF;
  return range.start.getTime() < end && rangeEnd > start;
}

/**
 * Conflits : plages autres que l'éditée qui disparaissent ou changent.
 * Exception : une plage en cours (ouverte ou finie au STOP) que la nouvelle
 * plage, commencée après elle, vient simplement terminer.
 */
function findConflicts(
  others: StateRange[],
  after: StateRange[],
  closingStart: number | null,
  splitRefs: ReadonlySet<string> = new Set(),
): StateRange[] {
  return others.filter((range) => {
    if (splitRefs.has(range.startReadingId)) return true;
    const matched = after.find((candidate) => candidate.startReadingId === range.startReadingId);
    if (!matched) return true;
    if (sameExtent(range, matched)) return false;
    const closedBySuccessor = closingStart !== null &&
      (range.endKind === 'open' || range.endKind === 'stop') &&
      matched.observableName === range.observableName &&
      matched.start.getTime() === range.start.getTime() &&
      matched.end?.getTime() === closingStart;
    return !closedBySuccessor;
  });
}

function previewAfter(after: StateRange[], before: StateRange[], extraIds: string[], spanStart: number, spanEnd: number): StateRange[] {
  const ids = new Set([...before.map((range) => range.startReadingId), ...extraIds]);
  return after.filter((range) => ids.has(range.startReadingId) ||
    (range.startReadingId.startsWith('new:') && overlaps(range, spanStart, spanEnd)) ||
    (range.start.getTime() >= spanStart && range.start.getTime() < spanEnd));
}

function error(code: RangeEditErrorCode, categoryId?: string): RangeEditPlan {
  return { ok: false, kind: 'error', error: { code, ...(categoryId ? { categoryId } : {}) } };
}

/**
 * Plan d'ajout ou de modification d'une plage. Rien n'est écrit : l'appelant
 * applique `operations` (plan sans conflit) ou `adjustment.operations` après
 * accord de l'utilisatrice.
 */
export function planRangeEdit(ranges: StateRanges, edit: RangeEdit): RangeEditPlan {
  const category = ranges.categories.find((candidate) => candidate.categoryId === edit.categoryId);
  if (!category) return error('unknown-category');
  if (!category.observableNames.includes(edit.observableName)) return error('unknown-observable', category.categoryId);
  const start = edit.start instanceof Date ? edit.start.getTime() : Number.NaN;
  const end = edit.end === null ? null : edit.end instanceof Date ? edit.end.getTime() : Number.NaN;
  if (!Number.isFinite(start) || (end !== null && !Number.isFinite(end))) return error('invalid-dates', category.categoryId);
  if (end !== null && end === start) return error('empty-range', category.categoryId);
  if (end !== null && end < start) return error('invalid-dates', category.categoryId);
  const edited = edit.rangeId ? category.ranges.find((range) => range.id === edit.rangeId) : null;
  if (edit.rangeId && !edited) return error('unknown-range', category.categoryId);

  const stops = ranges.stops.map((stop) => stop.at.getTime());
  if (end !== null && stops.some((stop) => stop > start && stop < end)) return error('crosses-stop', category.categoryId);

  const others = category.ranges.filter((range) => range !== edited);
  const primary = buildEditPieces(ranges, category, edit, edited ?? null, others, start, end, stops, true);
  if ('error' in primary) return { ok: false, kind: 'error', error: primary.error };
  if (primary.conflicts.length === 0) {
    return { ok: true, operations: primary.operations, after: primary.resultRange };
  }
  const plan: RangeConflictPlan = {
    ok: false,
    kind: 'conflict',
    conflicts: primary.conflicts,
    adjustment: primary.adjustment,
  };
  if (primary.adjustment.kind === 'split') {
    const alternative = buildEditPieces(ranges, category, edit, edited ?? null, others, start, end, stops, false);
    if (!('error' in alternative)) plan.alternative = alternative.adjustment;
  }
  return plan;
}

function buildEditPieces(
  ranges: StateRanges,
  category: CategoryStateRanges,
  edit: RangeEdit,
  edited: StateRange | null,
  others: StateRange[],
  start: number,
  end: number | null,
  stops: number[],
  splitEnclosing: boolean,
): { error: RangeEditError } | {
  operations: RangeOperation[];
  conflicts: StateRange[];
  resultRange: StateRange[];
  adjustment: RangeAdjustment;
} {
  // Fin effective de chaque autre plage sans la plage éditée : une fin souple
  // court jusqu'au prochain état restant, au STOP, ou reste ouverte.
  const effectiveEnd = (range: StateRange): number => {
    if (range.endKind === 'explicit' && range.end) return range.end.getTime();
    const startTime = range.start.getTime();
    const nextStart = others.map((other) => other.start.getTime()).filter((time) => time > startTime);
    return Math.min(...nextStart, firstStopAfter(stops, startTime) ?? INF);
  };
  const nextOtherStart = Math.min(...others.map((other) => other.start.getTime()).filter((time) => time > start), INF);
  const newEnd = end ?? Math.min(nextOtherStart, firstStopAfter(stops, start) ?? INF);

  const pieces: Piece[] = [];
  const splitRefs = new Set<string>();
  for (const range of others) {
    const rangeStart = range.start.getTime();
    const rangeEnd = effectiveEnd(range);
    const explicit = range.endKind === 'explicit';
    const fixedEnd = explicit && range.end ? range.end.getTime() : null;
    if (!(rangeStart < newEnd && rangeEnd > start)) {
      pieces.push({ name: range.observableName, start: rangeStart, end: fixedEnd, startRef: range.startReadingId, endRef: explicit ? range.endReadingId : null });
      continue;
    }
    const hasLeft = rangeStart < start;
    // Reste-t-il quelque chose après la plage voulue ? Seule la fin réelle le
    // dit : une plage terminée par la plage éditée n'a pas à reprendre ensuite.
    const currentEnd = range.end?.getTime() ?? INF;
    const hasRight = newEnd !== INF && currentEnd > newEnd && (!hasLeft || splitEnclosing);
    const closedByEdited = !!edited && range.endReadingId === edited.startReadingId;
    const rightEnd = fixedEnd ??
      (closedByEdited && category.stateEndObservableName && currentEnd !== INF ? currentEnd : null);
    if (hasLeft) {
      pieces.push({ name: range.observableName, start: rangeStart, end: null, startRef: range.startReadingId, endRef: null });
    }
    if (hasRight) {
      pieces.push({
        name: range.observableName,
        start: newEnd,
        end: rightEnd,
        startRef: hasLeft ? null : range.startReadingId,
        endRef: explicit ? range.endReadingId : null,
      });
    }
    if (hasLeft && hasRight) splitRefs.add(range.startReadingId);
  }
  pieces.push({
    name: edit.observableName,
    start,
    end,
    startRef: edited?.startReadingId ?? null,
    endRef: edited?.endKind === 'explicit' ? edited.endReadingId : null,
  });

  const strays = category.strayEnds
    .filter((stray) => stray.at.getTime() >= start && stray.at.getTime() < newEnd)
    .map((stray) => stray.readingId);
  const synthesized = synthesize(category, pieces, stops, strays);
  if ('error' in synthesized) return synthesized;

  const after = simulateRangeOperations(ranges, category, synthesized.operations);
  const conflicts = findConflicts(others, after, start, splitRefs);
  const resultRange = after.filter((range) => range.start.getTime() === start && range.observableName === edit.observableName);
  const spanStart = Math.min(start, ...conflicts.map((range) => range.start.getTime()));
  const spanEnd = Math.max(newEnd, ...conflicts.map((range) => range.end?.getTime() ?? INF));
  return {
    operations: synthesized.operations,
    conflicts,
    resultRange,
    adjustment: {
      kind: splitRefs.size > 0 ? 'split' : 'shorten',
      operations: synthesized.operations,
      before: conflicts,
      after: previewAfter(after, conflicts, resultRange.map((range) => range.startReadingId), spanStart, spanEnd),
    },
  };
}

/**
 * Plan de suppression d'une plage : son relevé de début et sa fin explicite.
 * Dans une catégorie à fin explicite, la plage précédente qui finissait au
 * début de la plage supprimée garde sa fin (le relevé devient une fin). Sans
 * fin explicite, cette plage s'allonge : c'est un conflit à confirmer
 * (`adjustment.kind = 'extend'`).
 */
export function planRangeDelete(ranges: StateRanges, rangeId: string): RangeEditPlan {
  const category = ranges.categories.find((candidate) => candidate.ranges.some((range) => range.id === rangeId));
  if (!category) return error('unknown-range');
  const removed = category.ranges.find((range) => range.id === rangeId) as StateRange;
  const others = category.ranges.filter((range) => range !== removed);
  const stops = ranges.stops.map((stop) => stop.at.getTime());
  const removedStart = removed.start.getTime();

  const pieces: Piece[] = others.map((range) => {
    const explicit = range.endKind === 'explicit';
    const keepsEndAtRemoved = !explicit && range.endKind === 'next' &&
      range.endReadingId === removed.startReadingId && !!category.stateEndObservableName;
    return {
      name: range.observableName,
      start: range.start.getTime(),
      end: explicit && range.end ? range.end.getTime() : keepsEndAtRemoved ? removedStart : null,
      startRef: range.startReadingId,
      endRef: explicit ? range.endReadingId : null,
    };
  });
  const synthesized = synthesize(category, pieces, stops, []);
  if ('error' in synthesized) return { ok: false, kind: 'error', error: synthesized.error };
  const after = simulateRangeOperations(ranges, category, synthesized.operations);
  const conflicts = findConflicts(others, after, null);
  if (conflicts.length === 0) return { ok: true, operations: synthesized.operations, after: [] };
  const spanStart = Math.min(...conflicts.map((range) => range.start.getTime()));
  const spanEnd = Math.max(...after.filter((range) => conflicts.some((c) => c.startReadingId === range.startReadingId))
    .map((range) => range.end?.getTime() ?? INF), removed.end?.getTime() ?? INF);
  return {
    ok: false,
    kind: 'conflict',
    conflicts,
    adjustment: {
      kind: 'extend',
      operations: synthesized.operations,
      before: [...conflicts, removed].sort((a, b) => a.start.getTime() - b.start.getTime()),
      after: previewAfter(after, conflicts, [], spanStart, spanEnd),
    },
  };
}

/** Durée d'une plage en ms, `null` si elle est ouverte. */
export function getRangeDuration(range: Pick<StateRange, 'start' | 'end'>): number | null {
  return range.end ? Math.max(0, range.end.getTime() - range.start.getTime()) : null;
}
