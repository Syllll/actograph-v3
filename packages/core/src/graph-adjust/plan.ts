import { ReadingTypeEnum } from '../enums';
import {
  planRangeDelete,
  planRangeEdit,
  type CategoryStateRanges,
  type RangeEditErrorCode,
  type RangeEditPlan,
  type RangeOperation,
  type StateRange,
} from '../utils/state-ranges';
import { rangeOperationsToBatch } from './batch';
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

const refuse = (reason: AdjustRefusal): AdjustPlan => ({ ok: false, reason });

function accept(
  code: AdjustAction['kind'],
  operations: ReadingBatchOperation[],
  params: Record<string, string | number | null | undefined>,
  follow: AdjustFollow[] = [],
): AdjustPlan {
  const count = (type: ReadingBatchOperation['type']) => operations.filter((operation) => operation.type === type).length;
  return {
    ok: true,
    operations,
    summary: {
      code,
      counts: { created: count('create'), updated: count('update'), deleted: count('delete') },
      params: Object.fromEntries(
        Object.entries(params).filter((entry): entry is [string, string | number] => entry[1] != null),
      ),
    },
    follow,
  };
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

/**
 * Les plans de plage retirent une fin explicite notée à l'instant de Fin, qui ne
 * change rien au tracé. Ici elle est gardée : une action n'efface pas un relevé
 * qu'elle ne vise pas. Seule la fin de l'état supprimé (`removed`) part avec lui.
 */
function keepEndsAtStop(
  model: AdjustModel,
  categoryId: string,
  operations: RangeOperation[],
  removed?: StateRange,
): RangeOperation[] {
  const stops = new Set(model.ranges.stops.map((stop) => stop.at.getTime()));
  const kept = new Set((findCategory(model, categoryId)?.ranges ?? [])
    .filter((range) => range !== removed && range.endKind === 'explicit' && range.end && stops.has(range.end.getTime()))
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
  const deltaMs = Math.round(action.deltaMs);
  if (deltaMs === 0) return refuse('no-change');
  const moved = [segment.startMarkId, segment.endMarkId]
    .map((id) => model.marks.find((mark) => mark.id === id))
    .filter((mark): mark is AdjustMark => !!mark);
  for (const mark of moved) {
    const refusal = placementRefusal(model, mark.atMs + deltaMs, mark.kind);
    if (refusal) return refuse(refusal);
  }
  if (deltaMs < segment.minDeltaMs || deltaMs > segment.maxDeltaMs) return refuse('out-of-bounds');
  return accept(
    action.kind,
    moved.map((mark) => moveReading(mark.id, mark.atMs + deltaMs)),
    { observable: segment.observableName, fromMs: segment.startMs, toMs: segment.startMs + deltaMs },
    orderMoves(moved.map((mark) => ({
      kind: 'move', categoryId: segment.categoryId, fromMs: mark.atMs, toMs: mark.atMs + deltaMs,
    }))),
  );
}

/**
 * Relevé(s) qui séparent deux états consécutifs, `null` s'ils ne se touchent pas.
 * De part et d'autre d'une Fin, les deux états restent distincts.
 */
function boundaryReadings(
  model: AdjustModel,
  before: StateRange | undefined,
  after: StateRange | undefined,
): string[] | null {
  const atMs = after?.start.getTime();
  if (!before?.end || !after || before.end.getTime() !== atMs) return null;
  if (model.ranges.stops.some((stop) => stop.at.getTime() === atMs)) return null;
  return before.endKind === 'explicit' && before.endReadingId
    ? [before.endReadingId, after.startReadingId]
    : [after.startReadingId];
}

function planChangeObservable(model: AdjustModel, action: ActionOf<'change-observable'>): AdjustPlan {
  const category = model.ranges.categories.find((candidate) =>
    candidate.ranges.some((range) => range.id === action.segmentId));
  const index = category?.ranges.findIndex((range) => range.id === action.segmentId) ?? -1;
  const range = category?.ranges[index];
  if (!category || !range) return refuse('unknown-target');
  const { observableName } = action;
  if (range.observableName === observableName) return refuse('no-change');
  const planned = operationsOrError(planRangeEdit(model.ranges, {
    rangeId: range.id,
    categoryId: category.categoryId,
    observableName,
    start: range.start,
    end: range.endKind === 'explicit' ? range.end : null,
  }));
  if (typeof planned === 'string') return refuse(planned);

  // L'état répété se fond dans son voisin : les relevés qui les séparaient sont inutiles.
  const previous = category.ranges[index - 1];
  const next = category.ranges[index + 1];
  const useless = new Set([
    ...(previous?.observableName === observableName ? boundaryReadings(model, previous, range) ?? [] : []),
    ...(next?.observableName === observableName ? boundaryReadings(model, range, next) ?? [] : []),
  ]);
  const operations = rangeOperationsToBatch(keepEndsAtStop(model, category.categoryId, planned))
    .filter((operation) => operation.type === 'create' || !useless.has(operation.readingId));
  const startMs = range.start.getTime();
  const endMs = range.end?.getTime() ?? null;
  return accept(
    action.kind,
    [...[...useless].map(deleteReading), ...operations],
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
  return accept(
    action.kind,
    [createReading(action.observableName, atMs)],
    { observable: action.observableName, previousObservable: current?.observableName, fromMs: atMs, toMs: current?.end?.getTime() },
  );
}

function planInsertPassage(model: AdjustModel, action: ActionOf<'insert-passage'>): AdjustPlan {
  const { categoryId, observableName } = action;
  const startMs = Math.round(action.startMs);
  const endMs = Math.round(action.endMs);
  const planned = operationsOrError(planRangeEdit(model.ranges, {
    categoryId, observableName, start: new Date(startMs), end: new Date(endMs),
  }));
  if (typeof planned === 'string') return refuse(planned);
  const refusal = placementRefusal(model, startMs, 'change') ?? placementRefusal(model, endMs, 'end');
  if (refusal) return refuse(refusal);
  const alreadyThere = findCategory(model, categoryId)?.ranges.some((range) =>
    range.observableName === observableName && range.start.getTime() <= startMs &&
    (range.end?.getTime() ?? Number.POSITIVE_INFINITY) >= endMs);
  if (alreadyThere) return refuse('no-change');

  const operations = rangeOperationsToBatch(keepEndsAtStop(model, categoryId, planned));
  const moves = operations.flatMap((operation): MoveFollow[] => {
    if (operation.type !== 'update' || !operation.patch.dateTime) return [];
    const mark = model.marks.find((candidate) => candidate.id === operation.readingId);
    return mark
      ? [{ kind: 'move', categoryId, fromMs: mark.atMs, toMs: operation.patch.dateTime.getTime() }]
      : [];
  });
  return accept(action.kind, operations, { observable: observableName, fromMs: startMs, toMs: endMs }, orderMoves(moves));
}

function planDeleteSegment(model: AdjustModel, action: ActionOf<'delete-segment'>): AdjustPlan {
  const range = model.ranges.categories
    .flatMap((category) => category.ranges)
    .find((candidate) => candidate.id === action.segmentId);
  if (!range) return refuse('unknown-target');
  const planned = operationsOrError(planRangeDelete(model.ranges, range.id));
  if (typeof planned === 'string') return refuse(planned);
  return accept(
    action.kind,
    rangeOperationsToBatch(keepEndsAtStop(model, range.categoryId, planned, range)),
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
    case 'insert-passage': return planInsertPassage(model, action);
    case 'delete-segment': return planDeleteSegment(model, action);
    case 'add-event': return planAddEvent(model, action);
    case 'delete-event': return planDeleteEvent(model, action);
  }
}
