import { ReadingTypeEnum } from '../enums';
import { getLocalTimeZone, shiftCivilDays } from '../utils/observation-time-zone';
import {
  planRangeDelete,
  simulateRangeOperations,
  type CategoryStateRanges,
  type RangeEditErrorCode,
  type RangeEditPlan,
  type RangeOperation,
  type StateRange,
} from '../utils/state-ranges';
import { rangeOperationsToBatch, summarizeBatch } from './batch';
import { isDateOnlyInstant } from './snap';
import { placementRefusal } from './spans';
import type {
  AdjustAction,
  AdjustFollow,
  AdjustMark,
  AdjustModel,
  AdjustPlan,
  AdjustRefusal,
  ReadingBatchOperation,
} from './types';

type ActionOf<K extends AdjustAction['kind']> = Extract<AdjustAction, { kind: K }>;
type MoveFollow = Extract<AdjustFollow, { kind: 'move' }>;

const DAY_MS = 24 * 3_600_000;

const refuse = (reason: AdjustRefusal): AdjustPlan => ({ ok: false, reason });

function accept(
  code: AdjustAction['kind'],
  operations: ReadingBatchOperation[],
  params: Record<string, string | number | null | undefined>,
  follow: AdjustFollow[] = [],
): AdjustPlan {
  const known = Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string | number] => entry[1] != null),
  );
  return { ok: true, operations, summary: summarizeBatch(code, operations, known), follow };
}

const moveReading = (readingId: string, toMs: number): ReadingBatchOperation =>
  ({ type: 'update', readingId, patch: { dateTime: new Date(toMs) } });

const deleteReading = (readingId: string): ReadingBatchOperation => ({ type: 'delete', readingId });

const createReading = (name: string, atMs: number): ReadingBatchOperation =>
  ({ type: 'create', key: 'new:0', reading: { type: ReadingTypeEnum.DATA, name, dateTime: new Date(atMs) } });

/**
 * Ordre dans lequel suivre les déplacements un par un : celui dont l'arrivée
 * peut coïncider avec le départ d'un autre passe après lui, pour qu'une
 * annotation ne soit jamais entraînée deux fois.
 */
function orderMoves(moves: MoveFollow[]): MoveFollow[] {
  const forward = moves.filter((move) => move.toMs > move.fromMs).sort((a, b) => b.fromMs - a.fromMs);
  const backward = moves.filter((move) => move.toMs < move.fromMs).sort((a, b) => a.fromMs - b.fromMs);
  return [...forward, ...backward];
}

function findCategory(model: AdjustModel, categoryId: string): CategoryStateRanges | undefined {
  return model.ranges.categories.find((category) => category.categoryId === categoryId);
}

/** Opérations d'un plan de plage, ajustement par défaut compris, ou le code du refus. */
function operationsOrError(plan: RangeEditPlan): RangeOperation[] | RangeEditErrorCode {
  if (plan.ok) return plan.operations;
  return plan.kind === 'conflict' ? plan.adjustment.operations : plan.error.code;
}

const isStopInstant = (model: AdjustModel, ms: number): boolean =>
  model.ranges.stops.some((stop) => stop.at.getTime() === ms);

/**
 * Les plans de plage retirent une fin explicite notée à l'instant de Fin, qui ne
 * change rien au tracé. Ici elle est gardée : une action n'efface pas un relevé
 * qu'elle ne vise pas. Seule la fin de l'état supprimé (`removed`) part avec lui.
 */
function keepEndsAtStop(
  model: AdjustModel,
  category: CategoryStateRanges,
  operations: RangeOperation[],
  removed: StateRange,
): RangeOperation[] {
  const kept = new Set(category.ranges
    .filter((range) => range !== removed && range.endKind === 'explicit' && range.end && isStopInstant(model, range.end.getTime()))
    .map((range) => range.endReadingId));
  return operations.filter((operation) => operation.type !== 'delete' || !kept.has(operation.readingId));
}

function planMoveMark(model: AdjustModel, action: ActionOf<'move-mark'>): AdjustPlan {
  const mark = model.marks.find((candidate) => candidate.id === action.markId);
  if (!mark) return refuse('unknown-target');
  if (mark.minMs === mark.maxMs) return refuse('not-movable');
  const toMs = Math.round(action.toMs);
  if (toMs === mark.atMs) return refuse('no-change');
  const refusal = placementRefusal(model, toMs, mark.kind);
  if (refusal) return refuse(refusal);
  if (toMs < mark.minMs || toMs > mark.maxMs) return refuse('out-of-bounds');
  return accept(
    action.kind,
    [moveReading(mark.id, toMs)],
    { observable: mark.observableName, previousObservable: mark.previousObservableName, fromMs: mark.atMs, toMs },
    [{ kind: 'move', categoryId: mark.categoryId, fromMs: mark.atMs, toMs }],
  );
}

function planMoveSegment(model: AdjustModel, action: ActionOf<'move-segment'>): AdjustPlan {
  const segment = model.segments.find((candidate) => candidate.id === action.segmentId);
  if (!segment) return refuse('unknown-target');
  if (segment.minDeltaMs === segment.maxDeltaMs) return refuse('not-movable');
  const { civilDays } = action;
  const days = Math.round(action.deltaMs / DAY_MS);
  const marks = [segment.startMarkId, segment.endMarkId]
    .map((id) => model.marks.find((mark) => mark.id === id))
    .filter((mark): mark is AdjustMark => !!mark);
  // Des relevés pris à une heure réelle se décalent du temps glissé, même si
  // la chronique n'affiche que les dates.
  const byDay = marks.every(({ atMs }) => isDateOnlyInstant(atMs, civilDays?.timeZone ?? getLocalTimeZone()));
  const shift = (ms: number) =>
    (civilDays && byDay ? shiftCivilDays(ms, days, civilDays.timeZone) : ms + Math.round(action.deltaMs));
  const moves = marks
    .map((mark) => ({ mark, toMs: shift(mark.atMs) }))
    .map((move) => ({ ...move, deltaMs: move.toMs - move.mark.atMs }));
  if (moves.every(({ deltaMs }) => deltaMs === 0)) return refuse('no-change');
  for (const { mark, toMs } of moves) {
    const refusal = placementRefusal(model, toMs, mark.kind);
    if (refusal) return refuse(refusal);
  }
  // En jours civils, les deux décalages diffèrent d'une heure si l'heure change
  // entre les deux bouts : l'un d'eux suffit à dire que l'état reste dans ses intervalles.
  const first = moves[0];
  const last = moves[moves.length - 1];
  const inBounds = first.toMs >= first.mark.minMs && last.toMs <= last.mark.maxMs &&
    moves.some(({ deltaMs }) => deltaMs >= segment.minDeltaMs && deltaMs <= segment.maxDeltaMs);
  if (!inBounds) return refuse('out-of-bounds');
  return accept(
    action.kind,
    moves.map(({ mark, toMs }) => moveReading(mark.id, toMs)),
    { observable: segment.observableName, fromMs: segment.startMs, toMs: first.toMs },
    orderMoves(moves.map(({ mark, toMs }) => ({
      kind: 'move', categoryId: segment.categoryId, fromMs: mark.atMs, toMs,
    }))),
  );
}

/** Vrai si `after` ne fait que répéter `before`, sans vide ni Fin entre les deux. */
function repeats(model: AdjustModel, before: StateRange, after: StateRange): boolean {
  const atMs = after.start.getTime();
  return before.observableName === after.observableName && before.end?.getTime() === atMs && !isStopInstant(model, atMs);
}

/**
 * Règle commune aux actions qui changent les états d'une catégorie : un état que
 * l'action rend identique à celui qui le précède se fond en lui. Son relevé de
 * début est supprimé, ainsi que les fins notées entre les deux. Une répétition
 * déjà présente avant l'action n'est pas touchée.
 */
function dropRepeatedStates(
  model: AdjustModel,
  category: CategoryStateRanges,
  operations: RangeOperation[],
): RangeOperation[] {
  const pairs = (ranges: readonly StateRange[]) => ranges.slice(1)
    .map((after, index) => ({ before: ranges[index], after }))
    .filter(({ before, after }) => repeats(model, before, after));
  const key = ({ before, after }: { before: StateRange; after: StateRange }) => `${before.id} ${after.id}`;
  const existing = new Set(pairs(category.ranges).map(key));
  const useless = new Set(pairs(simulateRangeOperations(model.ranges, category, operations))
    .filter((pair) => !existing.has(key(pair)))
    .flatMap(({ before, after }) => [
      ...(before.endKind === 'explicit' && before.endReadingId
        ? [
          before.endReadingId,
          ...category.strayEnds
            .filter((stray) => stray.at.getTime() === after.start.getTime())
            .map((stray) => stray.readingId),
        ]
        : []),
      after.startReadingId,
    ]));

  let created = 0;
  const kept = operations.filter((operation) =>
    !useless.has(operation.type === 'create' ? `new:${created++}` : operation.readingId));
  const deletes = [...useless]
    .filter((ref) => !ref.startsWith('new:'))
    .map((readingId): RangeOperation => ({ type: 'delete', readingId }));
  return [...deletes, ...kept];
}

function planChangeObservable(model: AdjustModel, action: ActionOf<'change-observable'>): AdjustPlan {
  const category = model.ranges.categories.find((candidate) =>
    candidate.ranges.some((range) => range.id === action.segmentId));
  const range = category?.ranges.find((candidate) => candidate.id === action.segmentId);
  if (!category || !range) return refuse('unknown-target');
  const { observableName } = action;
  if (range.observableName === observableName) return refuse('no-change');
  if (!category.observableNames.includes(observableName)) return refuse('unknown-observable');
  const operations = dropRepeatedStates(model, category, [
    { type: 'update', readingId: range.startReadingId, name: observableName },
  ]);
  const startMs = range.start.getTime();
  const endMs = range.end?.getTime() ?? null;
  return accept(
    action.kind,
    rangeOperationsToBatch(operations),
    { observable: observableName, previousObservable: range.observableName, fromMs: startMs, toMs: endMs },
    [{
      kind: 'observable', categoryId: category.categoryId, from: range.observableName, to: observableName, startMs, endMs,
    }],
  );
}

/**
 * Le nouvel état commence à `atMs` et dure jusqu'au changement suivant, à la fin
 * explicite ou à Fin. Dans un vide (avant le premier état, après une fin
 * explicite), il commence sans rien interrompre.
 */
function planSwitchFrom(model: AdjustModel, action: ActionOf<'switch-from'>): AdjustPlan {
  const category = findCategory(model, action.categoryId);
  if (!category) return refuse('unknown-category');
  if (!category.observableNames.includes(action.observableName)) return refuse('unknown-observable');
  const atMs = Math.round(action.atMs);
  const refusal = placementRefusal(model, atMs, 'change');
  if (refusal) return refuse(refusal);
  const current = category.ranges.find((range) =>
    range.start.getTime() <= atMs && atMs < (range.end?.getTime() ?? Number.POSITIVE_INFINITY));
  if (current?.observableName === action.observableName) return refuse('no-change');
  // Au même instant que le début de l'état, celui-ci n'aurait plus de durée.
  if (current?.start.getTime() === atMs) return refuse('empty-range');
  const operations = dropRepeatedStates(model, category, [{
    type: 'create', categoryId: category.categoryId, role: 'state', name: action.observableName, dateTime: new Date(atMs),
  }]);
  return accept(
    action.kind,
    rangeOperationsToBatch(operations),
    { observable: action.observableName, previousObservable: current?.observableName, fromMs: atMs, toMs: current?.end?.getTime() },
  );
}

function planDeleteSegment(model: AdjustModel, action: ActionOf<'delete-segment'>): AdjustPlan {
  const category = model.ranges.categories.find((candidate) =>
    candidate.ranges.some((range) => range.id === action.segmentId));
  const range = category?.ranges.find((candidate) => candidate.id === action.segmentId);
  if (!category || !range) return refuse('unknown-target');
  const planned = operationsOrError(planRangeDelete(model.ranges, range.id));
  if (typeof planned === 'string') return refuse(planned);
  const operations = dropRepeatedStates(model, category, keepEndsAtStop(model, category, planned, range));
  return accept(
    action.kind,
    rangeOperationsToBatch(operations),
    { observable: range.observableName, fromMs: range.start.getTime(), toMs: range.end?.getTime() },
  );
}

function planAddEvent(model: AdjustModel, action: ActionOf<'add-event'>): AdjustPlan {
  const category = model.categories.find((candidate) => candidate.categoryId === action.categoryId);
  if (!category || category.continuous) return refuse('unknown-category');
  if (!category.observableNames.includes(action.observableName)) return refuse('unknown-observable');
  const atMs = Math.round(action.atMs);
  const refusal = placementRefusal(model, atMs, 'event');
  if (refusal) return refuse(refusal);
  return accept(
    action.kind,
    [createReading(action.observableName, atMs)],
    { observable: action.observableName, fromMs: atMs },
  );
}

function planDeleteEvent(model: AdjustModel, action: ActionOf<'delete-event'>): AdjustPlan {
  const mark = model.marks.find((candidate) => candidate.id === action.markId && candidate.kind === 'event');
  if (!mark) return refuse('unknown-target');
  return accept(action.kind, [deleteReading(mark.id)], { observable: mark.observableName, fromMs: mark.atMs });
}

/**
 * Traduit une action faite sur le graphe en un lot de relevés, ou dit pourquoi
 * elle est refusée. Rien n'est écrit, et aucune opération ne touche Début, Fin
 * ou une pause.
 *
 * `summary.params` : `observable` (nom après l'action), `previousObservable`
 * (nom avant), `fromMs` et `toMs` (départ et arrivée d'un déplacement ; début et
 * fin de l'état sinon). Une valeur sans objet est absente.
 */
export function planAdjust(model: AdjustModel, action: AdjustAction): AdjustPlan {
  switch (action.kind) {
    case 'move-mark': return planMoveMark(model, action);
    case 'move-segment': return planMoveSegment(model, action);
    case 'change-observable': return planChangeObservable(model, action);
    case 'switch-from': return planSwitchFrom(model, action);
    case 'delete-segment': return planDeleteSegment(model, action);
    case 'add-event': return planAddEvent(model, action);
    case 'delete-event': return planDeleteEvent(model, action);
  }
}
