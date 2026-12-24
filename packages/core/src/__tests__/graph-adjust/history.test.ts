import {
  HISTORY_LIMIT,
  buildAdjustModel,
  buildReadingsChange,
  canRedo,
  canUndo,
  commitHistoryStep,
  createHistory,
  planAdjust,
  planHistoryStep,
  pushHistory,
  type AdjustAction,
  type HistoryDirection,
  type HistoryEntry,
  type HistoryState,
  type ReadingBatchOperation,
} from '../../graph-adjust';
import { planRestoreOriginal } from '../../original-readings';
import type { IReading } from '../../types';
import { applyBatch, at, contents, END, PROTOCOL, readingsOf } from './fixtures';

/** Une chronique ouverte : ses relevés et son historique, comme les tiendra l'interface. */
class Session {
  history: HistoryState = createHistory();
  private count = 0;

  constructor(public readings: IReading[]) {}

  write(operations: ReadingBatchOperation[], code = 'test'): void {
    const before = this.readings;
    const { readings, createdRefs } = applyBatch(before, operations);
    this.readings = readings;
    this.history = pushHistory(this.history, {
      id: `h${this.count++}`,
      at: 0,
      label: { code, counts: { created: 0, updated: 0, deleted: 0 }, params: {} },
      readings: buildReadingsChange(before, operations, createdRefs),
    });
  }

  adjust(action: AdjustAction): void {
    const plan = planAdjust(buildAdjustModel(this.readings, PROTOCOL), action);
    if (!plan.ok) throw new Error(`refus : ${plan.reason}`);
    this.write(plan.operations, action.kind);
  }

  step(direction: HistoryDirection): void {
    const step = planHistoryStep(this.history, direction, this.readings);
    if (!step.ok) throw new Error(step.reason);
    const { readings, createdRefs } = applyBatch(this.readings, step.operations);
    this.readings = readings;
    this.history = commitHistoryStep(this.history, direction, createdRefs);
  }
}

const sample = (): IReading[] => {
  const readings = readingsOf(
    [0, 'start'], [2, 'A'], [5, 'B'], [8, 'A'], [12, 'C'], [3, 'P'], [9, END], [4, 'X'], [15, 'pause'], [16, 'resume'], [30, 'stop'],
  );
  return readings.map((reading, index) => ({
    ...reading, description: index % 3 === 0 ? `note ${index}` : index % 3 === 1 ? '' : null, sortOrder: index % 2 ? index : null,
  }));
};

const ACTIONS: AdjustAction[] = [
  { kind: 'move-mark', markId: 'id:3', toMs: at(6) },
  { kind: 'move-segment', segmentId: 'id:3', deltaMs: 1000 },
  { kind: 'change-observable', segmentId: 'id:3', observableName: 'C' },
  { kind: 'change-observable', segmentId: 'id:3', observableName: 'A' },
  { kind: 'switch-from', categoryId: 'lieu', atMs: at(20), observableName: 'B' },
  { kind: 'insert-passage', categoryId: 'lieu', observableName: 'C', startMs: at(3), endMs: at(6) },
  { kind: 'delete-segment', segmentId: 'id:6' },
  { kind: 'add-event', categoryId: 'evt', observableName: 'Y', atMs: at(7) },
  { kind: 'delete-event', markId: 'id:8' },
];

describe('annuler et rétablir', () => {
  it.each(ACTIONS.map((action): [string, AdjustAction] => [action.kind, action]))('%s : exactement les mêmes relevés', (_kind, action) => {
    const session = new Session(sample());
    const before = contents(session.readings);
    session.adjust(action);
    const after = contents(session.readings);
    expect(after).not.toEqual(before);
    for (let round = 0; round < 3; round += 1) {
      session.step('undo');
      expect(contents(session.readings)).toEqual(before);
      session.step('redo');
      expect(contents(session.readings)).toEqual(after);
    }
  });

  it('« Rétablir les relevés d’origine » s’annule comme une action', () => {
    const session = new Session(sample());
    const origin = session.readings.slice(0, 4)
      .map(({ type, name = null, dateTime, description = null, sortOrder = null }) =>
        ({ type, name, ms: dateTime.getTime(), description, sortOrder }));
    const before = contents(session.readings);
    session.write(planRestoreOriginal([...origin, { ...origin[1], ms: at(29) }], session.readings));
    expect(session.readings).toHaveLength(5);
    session.step('undo');
    expect(contents(session.readings)).toEqual(before);
  });

  it('20 actions annulées en entier, puis toutes rétablies', () => {
    const session = new Session(sample());
    const states = [contents(session.readings)];
    for (let index = 0; index < 20; index += 1) {
      const { marks, segments } = buildAdjustModel(session.readings, PROTOCOL);
      const lieu = segments.filter((segment) => segment.categoryId === 'lieu');
      const cycle: AdjustAction[] = [
        { kind: 'add-event', categoryId: 'evt', observableName: 'Y', atMs: at(1 + index) - (index === 14 ? 500 : 0) },
        { kind: 'insert-passage', categoryId: 'lieu', observableName: 'B', startMs: at(20) + index * 100, endMs: at(20) + index * 100 + 50 },
        { kind: 'delete-segment', segmentId: lieu[1].id },
        { kind: 'move-mark', markId: marks[0].id, toMs: marks[0].atMs - 10 },
        { kind: 'delete-event', markId: marks.filter((mark) => mark.kind === 'event')[0].id },
      ];
      session.adjust(cycle[index % cycle.length]);
      states.push(contents(session.readings));
    }
    for (let index = 19; index >= 0; index -= 1) {
      session.step('undo');
      expect(contents(session.readings)).toEqual(states[index]);
    }
    expect(canUndo(session.history)).toBe(false);
    for (let index = 1; index <= 20; index += 1) {
      session.step('redo');
      expect(contents(session.readings)).toEqual(states[index]);
    }
    expect(canRedo(session.history)).toBe(false);
  });

  it('un relevé recréé garde le fil des actions plus anciennes et plus récentes', () => {
    const session = new Session(sample());
    const initial = contents(session.readings);
    session.adjust({ kind: 'move-mark', markId: 'id:8', toMs: at(5) });
    session.adjust({ kind: 'delete-event', markId: 'id:8' });
    session.step('undo');
    const recreated = session.history.aliases['id:8'];
    expect(session.readings.some((reading) => `id:${reading.id}` === recreated)).toBe(true);

    // L'action suivante désigne le relevé par sa nouvelle référence.
    session.adjust({ kind: 'delete-event', markId: recreated });
    session.step('undo');
    session.step('undo');
    expect(contents(session.readings)).toEqual(initial);
    session.step('redo');
    session.step('redo');
    expect(session.readings.some((reading) => reading.name === 'X')).toBe(false);
  });

  it('un relevé créé, annulé puis rétabli, reste suivi par l’action qui l’a modifié ensuite', () => {
    const session = new Session(sample());
    session.adjust({ kind: 'add-event', categoryId: 'evt', observableName: 'Y', atMs: at(7) });
    const created = session.readings.find((reading) => reading.name === 'Y');
    session.adjust({ kind: 'move-mark', markId: `id:${created?.id}`, toMs: at(10) });
    const after = contents(session.readings);
    for (const direction of ['undo', 'undo', 'redo', 'redo', 'undo', 'undo', 'redo', 'redo'] as const) session.step(direction);
    expect(contents(session.readings)).toEqual(after);
  });
});

describe('état périmé', () => {
  const moved = () => {
    const session = new Session(sample());
    session.adjust({ kind: 'move-mark', markId: 'id:3', toMs: at(6) });
    return session;
  };
  const patch = (readings: IReading[], id: number, change: Partial<IReading>) =>
    readings.map((reading) => (reading.id === id ? { ...reading, ...change } : reading));

  it('refuse si un relevé touché a changé ou disparu', () => {
    const { history, readings } = moved();
    const stale = { ok: false, reason: 'stale' };
    for (const change of [{ name: 'C' }, { dateTime: new Date(at(6.5)) }, { description: 'autre' }]) {
      expect(planHistoryStep(history, 'undo', patch(readings, 3, change))).toEqual(stale);
    }
    expect(planHistoryStep(history, 'undo', readings.filter((reading) => reading.id !== 3))).toEqual(stale);
  });

  it('ignore les autres relevés, l’ordre, et une description vide rendue absente', () => {
    const { history, readings } = moved();
    for (const [id, change] of [[4, { name: 'C' }], [3, { sortOrder: 99 }], [2, { description: null }]] as const) {
      expect(planHistoryStep(history, 'undo', patch(readings, id, change)).ok).toBe(true);
    }
  });

  it('refuse de recréer un relevé encore présent, et de rétablir par-dessus une modification', () => {
    const session = new Session(sample());
    const before = session.readings;
    session.adjust({ kind: 'delete-event', markId: 'id:8' });
    expect(planHistoryStep(session.history, 'undo', before)).toEqual({ ok: false, reason: 'stale' });
    session.step('undo');
    const recreated = Number(session.history.aliases['id:8'].slice(3));
    expect(planHistoryStep(session.history, 'redo', patch(session.readings, recreated, { name: 'Y' })))
      .toEqual({ ok: false, reason: 'stale' });
  });

  it('rien à annuler ni à rétablir', () => {
    for (const direction of ['undo', 'redo'] as const) {
      expect(planHistoryStep(createHistory(), direction, [])).toEqual({ ok: false, reason: 'empty' });
    }
  });
});

describe('pile', () => {
  const entry = (id: string, extra: Partial<HistoryEntry> = {}): HistoryEntry =>
    ({ id, at: 0, label: { code: 'x', counts: { created: 0, updated: 0, deleted: 0 }, params: {} }, ...extra });
  const ids = (state: HistoryState) => state.entries.map(({ id }) => id);

  it('une nouvelle action après une annulation efface les actions rétablissables', () => {
    let state = ['a', 'b', 'c'].reduce((value, id) => pushHistory(value, entry(id)), createHistory());
    state = commitHistoryStep(commitHistoryStep(state, 'undo', {}), 'undo', {});
    expect([canUndo(state), canRedo(state)]).toEqual([true, true]);
    state = pushHistory(state, entry('d'));
    expect(ids(state)).toEqual(['a', 'd']);
    expect([state.cursor, canRedo(state)]).toEqual([2, false]);
  });

  it('au-delà du plafond, les plus anciennes tombent', () => {
    let state = createHistory();
    for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) state = pushHistory(state, entry(`${index}`));
    expect([state.entries.length, state.cursor, state.entries[0].id]).toEqual([HISTORY_LIMIT, HISTORY_LIMIT, '5']);
    expect(ids(pushHistory(state, entry('z'), 2))).toEqual([`${HISTORY_LIMIT + 4}`, 'z']);
  });

  it('meta : clés entières, une clé absente est rendue à null', () => {
    const annotations = { v: 1, items: [] };
    const meta = { before: { annotations: undefined }, after: { annotations } };
    const state = pushHistory(createHistory(), entry('a', { meta }));
    const undo = planHistoryStep(state, 'undo', []);
    expect(undo).toMatchObject({ ok: true, operations: [], metaPatch: { annotations: null } });
    expect(planHistoryStep(commitHistoryStep(state, 'undo', {}), 'redo', [])).toMatchObject({ ok: true, metaPatch: { annotations } });
    const missingKey = pushHistory(createHistory(), entry('b', { meta: { before: {}, after: { annotations } } }));
    expect(planHistoryStep(missingKey, 'undo', [])).toMatchObject({ metaPatch: { annotations: null } });
    expect(planHistoryStep(pushHistory(createHistory(), entry('c')), 'undo', [])).toMatchObject({ metaPatch: null });
  });

  it('buildReadingsChange : seulement les relevés touchés, erreur sur une référence introuvable', () => {
    const readings = sample();
    const operations: ReadingBatchOperation[] = [
      { type: 'delete', readingId: 'id:2' },
      { type: 'update', readingId: 'id:3', patch: { name: 'C' } },
      { type: 'create', key: 'k', reading: { type: 'data', name: 'X', dateTime: new Date(at(1)) } },
    ];
    const change = buildReadingsChange(readings, operations, { k: 'id:77' });
    expect(change.before.map(({ ref, name }) => [ref, name])).toEqual([['id:2', 'A'], ['id:3', 'B']]);
    expect(change.after).toEqual([
      { ...change.before[1], name: 'C' },
      { ref: 'id:77', type: 'data', name: 'X', ms: at(1), description: null, sortOrder: null },
    ]);
    expect(() => buildReadingsChange(readings, operations, {})).toThrow(RangeError);
    expect(() => buildReadingsChange([], operations, { k: 'id:77' })).toThrow(RangeError);
  });
});
