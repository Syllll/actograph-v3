import { ProtocolItemActionEnum, ProtocolItemTypeEnum, ReadingTypeEnum } from '../enums';
import type { IProtocolItem, IReading } from '../types';
import { isStateEndObservable } from '../utils/observation-graph-meta';
import { compareReadingsByTime, compareStateEndFlags, getReadingTimeMs } from '../utils/reading-order';
import {
  getReadingRef,
  readingsToRanges,
  type CategoryStateRanges,
  type StateRange,
} from '../utils/state-ranges';
import { buildSpans, spanBounds } from './spans';
import type { AdjustCategory, AdjustMark, AdjustModel, AdjustSegment } from './types';

type Placement = Pick<AdjustModel, 'spans' | 'ranges'>;

/** Un relevé de catégorie continue, avec ce qui borne ses déplacements. */
interface Entry {
  ref: string;
  kind: 'change' | 'end';
  atMs: number;
  /** État qui commence ou se termine ; `null` pour une fin qui ne termine rien. */
  range: StateRange | null;
  /** Bornes de l'intervalle, `null` hors séance. */
  span: { minMs: number; maxMs: number } | null;
  /** Bornes entre les voisins et dans l'intervalle ; l'instant actuel en fait toujours partie. */
  minMs: number;
  maxMs: number;
}

function isDiscrete(category: IProtocolItem): boolean {
  return category.action === ProtocolItemActionEnum.Discrete;
}

function categoryEntries(category: CategoryStateRanges, placement: Placement): Entry[] {
  const entry = (ref: string, kind: Entry['kind'], at: Date, range: StateRange | null): Entry => {
    const atMs = at.getTime();
    return { ref, kind, atMs, range, span: spanBounds(placement, atMs, kind), minMs: atMs, maxMs: atMs };
  };
  const entries = [
    ...category.ranges.flatMap((range) => [
      entry(range.startReadingId, 'change', range.start, range),
      ...(range.endKind === 'explicit' && range.endReadingId && range.end
        ? [entry(range.endReadingId, 'end', range.end, range)]
        : []),
    ]),
    ...category.strayEnds.map((stray) => entry(stray.readingId, 'end', stray.at, null)),
  ].sort((a, b) => a.atMs - b.atMs || compareStateEndFlags(a.kind === 'end', b.kind === 'end'));

  entries.forEach((current, index) => {
    if (!current.span) return;
    const previousMs = entries[index - 1]?.atMs ?? Number.NEGATIVE_INFINITY;
    const nextMs = entries[index + 1]?.atMs ?? Number.POSITIVE_INFINITY;
    current.minMs = Math.min(current.atMs, Math.max(current.span.minMs, previousMs + 1));
    current.maxMs = Math.max(current.atMs, Math.min(current.span.maxMs, nextMs - 1));
  });
  return entries;
}

/** `previous` est l'état actif juste avant `range` : ni vide ni Fin entre les deux. */
function touches(previous: StateRange | null, range: StateRange): previous is StateRange {
  return previous?.end?.getTime() === range.start.getTime() && previous.endKind !== 'stop';
}

function categoryMarks(category: CategoryStateRanges, entries: readonly Entry[]): AdjustMark[] {
  let previous: StateRange | null = null;
  const marks: AdjustMark[] = [];
  for (const { ref, kind, atMs, minMs, maxMs, range } of entries) {
    if (!range) continue;
    marks.push({
      id: ref,
      kind,
      categoryId: category.categoryId,
      observableName: range.observableName,
      previousObservableName: kind === 'change' && touches(previous, range) ? previous.observableName : null,
      atMs,
      minMs,
      maxMs,
    });
    previous = range;
  }
  return marks;
}

/**
 * Un état se déplace en entier : son début et sa fin (changement suivant ou fin
 * explicite) bougent du même décalage, bornés par les relevés qui l'entourent
 * et par leurs intervalles. Un état terminé par Fin ou encore ouvert n'a que son
 * début à déplacer, avec les bornes de ce relevé.
 */
function buildSegment(range: StateRange, byRef: ReadonlyMap<string, Entry>): AdjustSegment {
  const start = byRef.get(range.startReadingId) as Entry;
  const endsOnReading = range.endKind === 'next' || range.endKind === 'explicit';
  const end = endsOnReading && range.endReadingId ? byRef.get(range.endReadingId) ?? null : null;
  let minDeltaMs = 0;
  let maxDeltaMs = 0;
  if (!end) {
    minDeltaMs = start.minMs - start.atMs;
    maxDeltaMs = start.maxMs - start.atMs;
  } else if (start.span && end.span) {
    minDeltaMs = Math.max(start.minMs - start.atMs, Math.min(0, end.span.minMs - end.atMs));
    maxDeltaMs = Math.min(end.maxMs - end.atMs, Math.max(0, start.span.maxMs - start.atMs));
  }
  return {
    id: range.id,
    categoryId: range.categoryId,
    observableName: range.observableName,
    startMs: start.atMs,
    endMs: range.end?.getTime() ?? null,
    startMarkId: start.ref,
    endMarkId: end?.ref ?? null,
    minDeltaMs,
    maxDeltaMs,
  };
}

function eventMarks(category: AdjustCategory, readings: readonly IReading[], placement: Placement): AdjustMark[] {
  const names = new Set(category.observableNames);
  return readings
    .map((reading, index) => ({ reading, ref: getReadingRef(reading, index) }))
    .filter(({ reading }) => reading.type === ReadingTypeEnum.DATA && !!reading.name && names.has(reading.name) &&
      !reading.name.startsWith('#') && Number.isFinite(getReadingTimeMs(reading)))
    .sort((a, b) => compareReadingsByTime(a.reading, b.reading))
    .map(({ reading, ref }) => {
      const atMs = getReadingTimeMs(reading);
      const { minMs, maxMs } = spanBounds(placement, atMs, 'event') ?? { minMs: atMs, maxMs: atMs };
      return {
        id: ref,
        kind: 'event',
        categoryId: category.categoryId,
        observableName: reading.name as string,
        previousObservableName: null,
        atMs,
        minMs,
        maxMs,
      };
    });
}

/**
 * Cibles d'ajustement d'une chronique et leurs bornes. Les repères et les
 * segments suivent l'ordre du protocole, puis le temps. Une fin explicite qui ne
 * termine aucun état n'est pas une cible, mais elle borne ses voisins.
 */
export function buildAdjustModel(
  readings: readonly IReading[],
  protocol: readonly IProtocolItem[],
): AdjustModel {
  const ranges = readingsToRanges(readings, protocol);
  const placement: Placement = { ranges, spans: buildSpans(readings) };
  const stateCategories = new Map(ranges.categories.map((category) => [category.categoryId, category]));
  const marks: AdjustMark[] = [];
  const segments: AdjustSegment[] = [];
  const categories: AdjustCategory[] = [];

  for (const item of protocol) {
    if (item.type !== ProtocolItemTypeEnum.Category) continue;
    const states = isDiscrete(item) ? undefined : stateCategories.get(item.id);
    if (states) {
      const entries = categoryEntries(states, placement);
      const byRef = new Map(entries.map((entry) => [entry.ref, entry]));
      categories.push({ categoryId: item.id, continuous: true, observableNames: states.observableNames });
      marks.push(...categoryMarks(states, entries));
      segments.push(...states.ranges.map((range) => buildSegment(range, byRef)));
    } else {
      const category: AdjustCategory = {
        categoryId: item.id,
        continuous: false,
        observableNames: (item.children ?? [])
          .filter((child) => child.type === ProtocolItemTypeEnum.Observable && !isStateEndObservable(child) && !!child.name)
          .map((child) => child.name),
      };
      categories.push(category);
      marks.push(...eventMarks(category, readings, placement));
    }
  }
  return { ...placement, marks, segments, categories };
}
