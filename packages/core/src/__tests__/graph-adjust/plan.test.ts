import { ReadingTypeEnum } from '../../enums';
import { buildAdjustModel, planAdjust, type AdjustAction, type AdjustPlan } from '../../graph-adjust';
import type { IReading } from '../../types';
import { applyBatch, at, END, PROTOCOL, readingsOf, seconds, timeline } from './fixtures';

type Rows = Array<[number, string]>;

const plan = (rows: Rows, action: AdjustAction): AdjustPlan =>
  planAdjust(buildAdjustModel(readingsOf(...rows), PROTOCOL), action);

/** Applique une action acceptée : relevés obtenus, et ce que dit le plan. */
function run(rows: Rows, action: AdjustAction) {
  const result = plan(rows, action);
  if (!result.ok) throw new Error(`refus : ${result.reason}`);
  const { counts, code, params } = result.summary;
  expect(code).toBe(action.kind);
  return {
    data: timeline(applyBatch(readingsOf(...rows), result.operations).readings),
    counts: [counts.created, counts.updated, counts.deleted],
    params,
    follow: result.follow,
  };
}

const reasonOf = (rows: Rows, action: AdjustAction): string | null => {
  const result = plan(rows, action);
  return result.ok ? null : result.reason;
};

const LIEU: Rows = [[0, 'start'], [2, 'A'], [5, 'B'], [8, 'C'], [20, 'stop']];
const PAUSED: Rows = [[0, 'start'], [2, 'A'], [4, 'pause'], [6, 'resume'], [7, 'B'], [10, 'X'], [20, 'stop']];

describe('move-mark', () => {
  const move = (markId: string, to: number): AdjustAction => ({ kind: 'move-mark', markId, toMs: at(to) });

  it('déplace un changement : une modification, que les annotations suivent', () => {
    expect(run(LIEU, move('id:3', 6.5))).toEqual({
      data: [[2, 'A'], [6.5, 'B'], [8, 'C']],
      counts: [0, 1, 0],
      params: { observable: 'B', previousObservable: 'A', fromMs: at(5), toMs: at(6.5) },
      follow: [{ kind: 'move', categoryId: 'lieu', fromMs: at(5), toMs: at(6.5) }],
    });
  });

  it('déplace une fin explicite et un événement', () => {
    expect(run([[0, 'start'], [1, 'P'], [3, END], [9, 'stop']], move('id:3', 9)).data).toEqual([[1, 'P'], [9, END]]);
    expect(run(PAUSED, move('id:6', 20)).data).toContainEqual([20, 'X']);
  });

  it('accepte chaque borne et refuse 1 ms au-delà', () => {
    expect(run(LIEU, move('id:3', 2.001)).data[1]).toEqual([2.001, 'B']);
    expect(run(LIEU, move('id:3', 7.999)).data[1]).toEqual([7.999, 'B']);
    expect(run(LIEU, move('id:2', 0)).data[0]).toEqual([0, 'A']);
    expect(run(PAUSED, move('id:5', 6)).data).toContainEqual([6, 'B']);
    for (const [id, to] of [['id:3', 2], ['id:3', 8], ['id:2', -0.001], ['id:4', 20]] as const) {
      expect(reasonOf(LIEU, move(id, to))).toBe('out-of-bounds');
    }
  });

  it('refus : pause, sur place, cible inconnue, relevé hors séance', () => {
    expect(reasonOf(PAUSED, move('id:5', 5))).toBe('in-pause');
    expect(reasonOf(PAUSED, move('id:5', 3))).toBe('out-of-bounds');
    expect(reasonOf([[0, 'start'], [1, 'X'], [3, 'pause'], [9, 'stop']], move('id:2', 5))).toBe('in-pause');
    expect(reasonOf([[0, 'start'], [1, 'X'], [3, 'stop'], [5, 'start']], move('id:2', 4))).toBe('out-of-bounds');
    expect(reasonOf(LIEU, move('id:3', 5))).toBe('no-change');
    for (const id of ['id:1', 'id:5', 'id:99']) expect(reasonOf(LIEU, move(id, 6))).toBe('unknown-target');
    expect(reasonOf([[0, 'A'], [1, 'start'], [5, 'stop']], move('id:1', 2))).toBe('not-movable');
    for (const to of [NaN, Infinity]) expect(reasonOf([[0, 'start'], [2, 'A']], move('id:2', to))).toBe('out-of-bounds');
  });
});

describe('move-segment', () => {
  const move = (segmentId: string, delta: number): AdjustAction => ({ kind: 'move-segment', segmentId, deltaMs: delta * 1000 });

  it('déplace le début et la fin ; le bout qui avance est suivi en premier', () => {
    expect(run(LIEU, move('id:3', 3))).toEqual({
      data: [[2, 'A'], [8, 'B'], [11, 'C']],
      counts: [0, 2, 0],
      params: { observable: 'B', fromMs: at(5), toMs: at(8) },
      follow: [
        { kind: 'move', categoryId: 'lieu', fromMs: at(8), toMs: at(11) },
        { kind: 'move', categoryId: 'lieu', fromMs: at(5), toMs: at(8) },
      ],
    });
    const back = run([[0, 'start'], [4, 'P'], [6, END], [9, 'stop']], move('id:2', -2));
    expect(back.data).toEqual([[2, 'P'], [4, END]]);
    expect(back.follow.map((item) => item.kind === 'move' && seconds(item.fromMs))).toEqual([4, 6]);
  });

  it('terminé par Fin ou ouvert : seul le début bouge', () => {
    const last = run(LIEU, move('id:4', 2));
    expect([last.data[2], last.counts]).toEqual([[10, 'C'], [0, 1, 0]]);
    expect(run([[0, 'start'], [2, 'A']], move('id:2', 100)).data).toEqual([[102, 'A']]);
  });

  it('refus', () => {
    expect(reasonOf(LIEU, move('id:3', 0))).toBe('no-change');
    expect(reasonOf(LIEU, move('id:3', -3))).toBe('out-of-bounds');
    expect(reasonOf(LIEU, move('id:3', 12))).toBe('out-of-bounds');
    expect(reasonOf(PAUSED, move('id:2', 2.5))).toBe('in-pause');
    expect(reasonOf(LIEU, move('id:9', 1))).toBe('unknown-target');
    expect(reasonOf([[0, 'start'], [2, 'P'], [4, 'pause'], [5, END], [6, 'resume']], move('id:2', 1))).toBe('not-movable');
  });
});

describe('change-observable', () => {
  const change = (segmentId: string, observableName: string): AdjustAction =>
    ({ kind: 'change-observable', segmentId, observableName });

  it('une modification, et les annotations changent de ligne', () => {
    expect(run(LIEU, change('id:3', 'A'))).toMatchObject({ counts: [0, 0, 1] });
    expect(run(LIEU, change('id:4', 'A'))).toEqual({
      data: [[2, 'A'], [5, 'B'], [8, 'A']],
      counts: [0, 1, 0],
      params: { observable: 'A', previousObservable: 'C', fromMs: at(8), toMs: at(20) },
      follow: [{ kind: 'observable', categoryId: 'lieu', from: 'C', to: 'A', startMs: at(8), endMs: at(20) }],
    });
  });

  it.each([
    ['précédent identique', 'A', [[2, 'A'], [8, 'C']], [0, 0, 1]],
    ['suivant identique', 'C', [[2, 'A'], [5, 'C']], [0, 1, 1]],
  ])('%s : le relevé devenu inutile est supprimé', (_label, name, data, counts) => {
    expect(run(LIEU, change('id:3', name))).toMatchObject({ data, counts });
  });

  it('les deux voisins identiques', () => {
    const rows: Rows = [[0, 'start'], [2, 'A'], [5, 'B'], [8, 'A'], [12, 'C']];
    expect(run(rows, change('id:3', 'A'))).toMatchObject({ data: [[2, 'A'], [12, 'C']], counts: [0, 0, 2] });
  });

  it('une fin notée entre deux états devenus identiques part avec eux', () => {
    const rows: Rows = [[0, 'start'], [1, 'P'], [3, END], [3, 'Q'], [6, END], [9, 'stop']];
    expect(run(rows, change('id:4', 'P'))).toMatchObject({ data: [[1, 'P'], [6, END]], counts: [0, 0, 2] });
    expect(run(rows, change('id:2', 'Q'))).toMatchObject({ data: [[1, 'Q'], [6, END]], counts: [0, 1, 2] });
  });

  it('des états séparés par un vide ou par une Fin restent distincts', () => {
    const gap: Rows = [[0, 'start'], [1, 'P'], [3, END], [4, 'Q'], [9, 'stop']];
    expect(run(gap, change('id:4', 'P'))).toMatchObject({ data: [[1, 'P'], [3, END], [4, 'P']], counts: [0, 1, 0] });
    const sessions: Rows = [[0, 'start'], [1, 'A'], [5, 'stop'], [5, 'start'], [5, 'B'], [9, 'stop']];
    expect(run(sessions, change('id:5', 'A'))).toMatchObject({ data: [[1, 'A'], [5, 'A']], counts: [0, 1, 0] });
  });

  it('garde une fin explicite notée à l’instant de Fin', () => {
    const rows: Rows = [[0, 'start'], [1, 'P'], [9, 'stop'], [9, END]];
    expect(run(rows, change('id:2', 'Q'))).toMatchObject({ data: [[1, 'Q'], [9, END]], counts: [0, 1, 0] });
  });

  it('refus', () => {
    expect(reasonOf(LIEU, change('id:3', 'B'))).toBe('no-change');
    expect(reasonOf(LIEU, change('id:3', 'P'))).toBe('unknown-observable');
    expect(reasonOf(LIEU, change('id:1', 'B'))).toBe('unknown-target');
  });
});

describe('switch-from', () => {
  const change = (time: number, observableName: string, categoryId = 'lieu'): AdjustAction =>
    ({ kind: 'switch-from', categoryId, atMs: at(time), observableName });

  it('une création, jusqu’au changement suivant ou à la fin explicite', () => {
    expect(run(LIEU, change(6, 'C'))).toEqual({
      data: [[2, 'A'], [5, 'B'], [6, 'C'], [8, 'C']],
      counts: [1, 0, 0],
      params: { observable: 'C', previousObservable: 'B', fromMs: at(6), toMs: at(8) },
      follow: [],
    });
    expect(run([[0, 'start'], [1, 'P'], [5, END], [9, 'stop']], change(3, 'Q', 'poste')).data)
      .toEqual([[1, 'P'], [3, 'Q'], [5, END]]);
  });

  it('dans un vide, commence un état', () => {
    expect(run(LIEU, change(1, 'B'))).toMatchObject({ data: [[1, 'B'], [2, 'A'], [5, 'B'], [8, 'C']], counts: [1, 0, 0] });
  });

  it('refus', () => {
    expect(reasonOf(LIEU, change(6, 'B'))).toBe('no-change');
    expect(reasonOf(LIEU, change(5, 'C'))).toBe('empty-range');
    expect(reasonOf(LIEU, change(20, 'A'))).toBe('out-of-bounds');
    expect(reasonOf(LIEU, change(21, 'A'))).toBe('out-of-bounds');
    expect(reasonOf(PAUSED, change(5, 'B'))).toBe('in-pause');
    expect(reasonOf(LIEU, change(6, 'P'))).toBe('unknown-observable');
    expect(reasonOf(LIEU, change(6, END, 'poste'))).toBe('unknown-observable');
    expect(reasonOf(LIEU, change(6, 'X', 'evt'))).toBe('unknown-category');
  });
});

describe('insert-passage', () => {
  const insert = (start: number, end: number, observableName: string, categoryId = 'lieu'): AdjustAction =>
    ({ kind: 'insert-passage', categoryId, observableName, startMs: at(start), endMs: at(end) });

  it('au milieu d’un état : deux créations, puis retour à l’état précédent', () => {
    expect(run(LIEU, insert(10, 12, 'A'))).toEqual({
      data: [[2, 'A'], [5, 'B'], [8, 'C'], [10, 'A'], [12, 'C']],
      counts: [2, 0, 0],
      params: { observable: 'A', fromMs: at(10), toMs: at(12) },
      follow: [],
    });
    const explicit: Rows = [[0, 'start'], [1, 'P'], [8, END], [9, 'stop']];
    expect(run(explicit, insert(3, 4, 'Q', 'poste')).data).toEqual([[1, 'P'], [3, 'Q'], [4, 'P'], [8, END]]);
  });

  it('à cheval sur un changement : celui-ci est repoussé, et suivi', () => {
    expect(run(LIEU, insert(4, 6, 'C'))).toMatchObject({
      data: [[2, 'A'], [4, 'C'], [6, 'B'], [8, 'C']],
      counts: [1, 1, 0],
      follow: [{ kind: 'move', categoryId: 'lieu', fromMs: at(5), toMs: at(6) }],
    });
  });

  it('dans un vide : avec fin explicite seulement', () => {
    const rows: Rows = [[0, 'start'], [9, 'stop']];
    expect(run(rows, insert(3, 4, 'Q', 'poste')).data).toEqual([[3, 'Q'], [4, END]]);
    expect(reasonOf(rows, insert(3, 4, 'A'))).toBe('explicit-end-required');
    expect(run(rows, insert(3, 9, 'A')).data).toEqual([[3, 'A']]);
  });

  it('garde la fin explicite d’un autre état, notée à l’instant de Fin', () => {
    const rows: Rows = [[0, 'start'], [1, 'P'], [3, END], [5, 'Q'], [9, END], [9, 'stop']];
    expect(run(rows, insert(3.5, 4, 'R', 'poste')).data)
      .toEqual([[1, 'P'], [3, END], [3.5, 'R'], [4, END], [5, 'Q'], [9, END]]);
  });

  it('refus', () => {
    expect(reasonOf(LIEU, insert(10, 12, 'C'))).toBe('no-change');
    expect(reasonOf(LIEU, insert(10, 10, 'A'))).toBe('empty-range');
    expect(reasonOf(LIEU, insert(12, 10, 'A'))).toBe('invalid-dates');
    expect(reasonOf(LIEU, insert(12, 21, 'A'))).toBe('crosses-stop');
    expect(reasonOf(LIEU, insert(-1, 3, 'B'))).toBe('out-of-bounds');
    expect(reasonOf(PAUSED, insert(3, 5, 'B'))).toBe('in-pause');
    expect(reasonOf(PAUSED, insert(5, 6.5, 'B'))).toBe('in-pause');
    expect(reasonOf(LIEU, insert(10, 12, 'X', 'evt'))).toBe('unknown-category');
  });
});

describe('delete-segment', () => {
  const remove = (segmentId: string): AdjustAction => ({ kind: 'delete-segment', segmentId });

  it('sans fin explicite, l’état précédent s’allonge', () => {
    expect(run(LIEU, remove('id:3'))).toEqual({
      data: [[2, 'A'], [8, 'C']], counts: [0, 0, 1],
      params: { observable: 'B', fromMs: at(5), toMs: at(8) }, follow: [],
    });
    expect(run(LIEU, remove('id:2')).data).toEqual([[5, 'B'], [8, 'C']]);
    expect(run(LIEU, remove('id:4')).data).toEqual([[2, 'A'], [5, 'B']]);
    expect(run([[0, 'start'], [2, 'A']], remove('id:2')).data).toEqual([]);
  });

  it('avec fin explicite, l’état précédent garde sa fin', () => {
    const rows: Rows = [[0, 'start'], [1, 'P'], [3, 'Q'], [6, END], [9, 'stop']];
    expect(run(rows, remove('id:3'))).toMatchObject({ data: [[1, 'P'], [3, END]], counts: [0, 1, 1] });
  });

  it('une fin notée à l’instant de Fin part avec son état, pas avec un autre', () => {
    const rows: Rows = [[0, 'start'], [1, 'P'], [3, END], [5, 'Q'], [9, END], [9, 'stop']];
    expect(run(rows, remove('id:4')).data).toEqual([[1, 'P'], [3, END]]);
    expect(run(rows, remove('id:2')).data).toEqual([[5, 'Q'], [9, END]]);
  });

  it('refus', () => expect(reasonOf(LIEU, remove('id:9'))).toBe('unknown-target'));
});

describe('événements', () => {
  const add = (time: number, observableName: string, categoryId = 'evt'): AdjustAction =>
    ({ kind: 'add-event', categoryId, observableName, atMs: at(time) });

  it('ajoute et supprime', () => {
    expect(run(PAUSED, add(20, 'Y'))).toMatchObject({
      data: [[2, 'A'], [7, 'B'], [10, 'X'], [20, 'Y']], counts: [1, 0, 0], params: { observable: 'Y', fromMs: at(20) }, follow: [],
    });
    expect(run(PAUSED, { kind: 'delete-event', markId: 'id:6' })).toMatchObject({
      data: [[2, 'A'], [7, 'B']], counts: [0, 0, 1], params: { observable: 'X', fromMs: at(10) },
    });
  });

  it('refus', () => {
    expect(reasonOf(PAUSED, add(5, 'X'))).toBe('in-pause');
    expect(reasonOf(PAUSED, add(21, 'X'))).toBe('out-of-bounds');
    expect(reasonOf(PAUSED, add(3, 'A'))).toBe('unknown-observable');
    expect(reasonOf(PAUSED, add(3, 'A', 'lieu'))).toBe('unknown-category');
    for (const markId of ['id:2', 'id:1', 'id:9']) {
      expect(reasonOf(PAUSED, { kind: 'delete-event', markId })).toBe('unknown-target');
    }
  });
});

describe('propriété : toute action acceptée laisse des relevés cohérents', () => {
  /** Générateur pseudo-aléatoire à graine (mulberry32). */
  function generator(seed: number) {
    let state = seed;
    const next = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
    return { next, int, pick: <T>(values: readonly T[]): T => values[int(0, values.length - 1)] };
  }
  type Random = ReturnType<typeof generator>;

  /** Une à deux séances, pauses comprises ; dans une catégorie, un instant ne sert qu'une fois. */
  function randomRows({ next, int, pick }: Random): Rows {
    const rows: Rows = [];
    const active: number[] = [];
    let time = 0;
    const sessions = int(1, 2);
    for (let session = 0; session < sessions; session += 1) {
      rows.push([time, 'start']);
      for (let part = int(0, 2); part >= 0; part -= 1) {
        const until = time + int(2, 12);
        for (; time < until; time += 1) active.push(time);
        if (part > 0) {
          rows.push([time, 'pause']);
          time += int(1, 4);
          rows.push([time, 'resume']);
        }
      }
      if (session < sessions - 1 || next() < 0.7) rows.push([time, 'stop']);
      time += int(0, 1) * int(1, 5);
      if (rows[rows.length - 1][1] === 'stop' && next() < 0.3) rows.push([rows[rows.length - 1][0], END]);
    }
    for (const instant of active) {
      if (next() < 0.35) rows.push([instant, pick(['A', 'B', 'C'])]);
      if (next() < 0.35) rows.push([instant, pick(['P', 'Q', 'R', END])]);
      if (next() < 0.1) rows.push([instant, END]);
      if (next() < 0.2) rows.push([instant, pick(['X', 'Y'])]);
    }
    return rows;
  }

  function randomAction(readings: IReading[], random: Random): AdjustAction {
    const { int, pick, next } = random;
    const model = buildAdjustModel(readings, PROTOCOL);
    const last = Math.max(...readings.map((reading) => seconds(reading.dateTime.getTime())));
    const time = () => at(next() < 0.7 ? int(-1, last + 2) : int(-1000, (last + 2) * 1000) / 1000);
    const categoryId = pick(['lieu', 'poste']);
    const state = () => pick(categoryId === 'lieu' ? ['A', 'B', 'C'] : ['P', 'Q', 'R']);
    const markId = model.marks.length ? pick(model.marks).id : 'aucun';
    const segment = model.segments.length ? pick(model.segments) : null;
    const segmentId = segment?.id ?? 'aucun';
    switch (int(0, 9)) {
      case 0: return { kind: 'move-mark', markId, toMs: time() };
      case 1: {
        const mark = model.marks.find((candidate) => candidate.id === markId);
        const bound = mark ? pick([mark.minMs, mark.maxMs]) : 0;
        return { kind: 'move-mark', markId, toMs: Number.isFinite(bound) ? bound : at(999) };
      }
      case 2: return { kind: 'move-segment', segmentId, deltaMs: int(-6000, 6000) };
      case 3: {
        const bound = segment ? pick([segment.minDeltaMs, segment.maxDeltaMs]) : 0;
        return { kind: 'move-segment', segmentId, deltaMs: Number.isFinite(bound) ? bound : 999_000 };
      }
      case 4: return {
        kind: 'change-observable', segmentId, observableName: pick(segment?.categoryId === 'poste' ? ['P', 'Q', 'R'] : ['A', 'B', 'C']),
      };
      case 5: return { kind: 'switch-from', categoryId, atMs: time(), observableName: state() };
      case 6: {
        const startMs = time();
        return { kind: 'insert-passage', categoryId, observableName: state(), startMs, endMs: startMs + int(1, 8000) };
      }
      case 7: return { kind: 'delete-segment', segmentId };
      case 8: return { kind: 'add-event', categoryId: 'evt', observableName: pick(['X', 'Y']), atMs: time() };
      default: return { kind: 'delete-event', markId };
    }
  }

  const isMarker = (reading: IReading) => reading.type !== ReadingTypeEnum.DATA;

  /** Première incohérence trouvée, `null` s'il n'y en a pas (sans `expect` : des milliers d'appels). */
  function inconsistency(readings: IReading[]): string | null {
    const { ranges, spans, marks, segments } = buildAdjustModel(readings, PROTOCOL);
    const emptyRange = ranges.categories.flatMap((category) => category.ranges)
      .some((range) => range.end && range.end.getTime() <= range.start.getTime());
    if (emptyRange) return 'plage vide ou inversée';
    const outside = readings.some((reading) => {
      const ms = reading.dateTime.getTime();
      return !isMarker(reading) && !spans.some(({ startMs, endMs }) => startMs <= ms && (endMs === null || ms <= endMs));
    });
    if (outside) return 'relevé hors séance';
    if (marks.some((mark) => mark.minMs > mark.atMs || mark.atMs > mark.maxMs)) return 'bornes d’un repère';
    if (segments.some((segment) => segment.minDeltaMs > 0 || segment.maxDeltaMs < 0)) return 'bornes d’un segment';
    return null;
  }

  it('2 000 jeux de relevés, 6 actions chacun', () => {
    const accepted: Record<string, number> = {};
    for (let seed = 1; seed <= 2000; seed += 1) {
      const random = generator(seed);
      let readings = readingsOf(...randomRows(random));
      expect(inconsistency(readings)).toBeNull();
      for (let step = 0; step < 6; step += 1) {
        const action = randomAction(readings, random);
        const result = planAdjust(buildAdjustModel(readings, PROTOCOL), action);
        if (!result.ok) continue;
        accepted[action.kind] = (accepted[action.kind] ?? 0) + 1;
        const before = readings;
        readings = applyBatch(before, result.operations).readings;
        const problem = result.operations.length === 0
          ? 'aucune opération'
          : JSON.stringify(readings.filter(isMarker)) !== JSON.stringify(before.filter(isMarker))
            ? 'Début, Fin ou pause modifiés'
            : inconsistency(readings);
        if (problem) throw new Error(`${problem} : graine ${seed}, ${JSON.stringify(action)} sur ${JSON.stringify(before)}`);
      }
    }
    expect(Object.keys(accepted)).toHaveLength(8);
    for (const count of Object.values(accepted)) expect(count).toBeGreaterThan(200);
  });
});
