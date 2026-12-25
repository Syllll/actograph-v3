import { ReadingTypeEnum } from '../../enums';
import {
  buildAdjustModel,
  buildReadingsChange,
  commitHistoryStep,
  createHistory,
  planAdjust,
  planHistoryStep,
  pushHistory,
  type AdjustAction,
  type AdjustPlan,
  type HistoryDirection,
  type ReadingBatchOperation,
} from '../../graph-adjust';
import type { IReading } from '../../types';
import { applyBatch, at, END, PROTOCOL, rangesOf, readingsOf, seconds, timeline } from './fixtures';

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

  it('en jours civils, les deux bouts restent à midi malgré un changement d’heure', () => {
    const timeZone = 'Europe/Paris';
    const noon = (day: string) => Date.parse(`${day}T12:00:00.000Z`) - 3_600_000 * (day < '2026-10-25' ? 2 : 1);
    const readings = readingsOf([0, 'start'], [1, 'P'], [2, END], [3, 'stop']);
    ['2026-10-01', '2026-10-20', '2026-10-23', '2026-10-29'].forEach((day, index) => {
      readings[index].dateTime = new Date(noon(day));
    });
    const model = buildAdjustModel(readings, PROTOCOL);
    const shifted = (deltaMs: number) => {
      const result = planAdjust(model, { kind: 'move-segment', segmentId: 'id:2', deltaMs, civilDays: { timeZone } });
      return result.ok
        ? applyBatch(readings, result.operations).readings.slice(1, 3).map((reading) => reading.dateTime.getTime())
        : result.reason;
    };
    const day = 24 * 3_600_000;
    expect(shifted(4 * day)).toEqual([noon('2026-10-24'), noon('2026-10-27')]);
    expect(shifted(6 * day + 3_600_000)).toEqual([noon('2026-10-26'), noon('2026-10-29')]);
    expect(shifted(-19 * day)).toEqual([noon('2026-10-01'), noon('2026-10-04')]);
    expect([shifted(7 * day), shifted(-20 * day), shifted(day / 3)]).toEqual(['out-of-bounds', 'out-of-bounds', 'no-change']);
    // Relevés pris à une heure réelle : ils se décalent du temps glissé.
    readings[1].dateTime = new Date(noon('2026-10-20') + 60_000);
    readings[2].dateTime = new Date(noon('2026-10-23') + 60_000);
    const timed = planAdjust(buildAdjustModel(readings, PROTOCOL),
      { kind: 'move-segment', segmentId: 'id:2', deltaMs: 3 * 3_600_000, civilDays: { timeZone } });
    expect(timed.ok && timed.operations.length).toBe(2);
    expect(timed.ok && applyBatch(readings, timed.operations).readings[1].dateTime.getTime())
      .toBe(noon('2026-10-20') + 60_000 + 3 * 3_600_000);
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

  it('ne touche pas aux autres relevés du même instant', () => {
    expect(run([[0, 'start'], [5, 'A'], [5, 'B'], [8, 'A']], change('id:3', 'C')))
      .toMatchObject({ data: [[5, 'A'], [5, 'C'], [8, 'A']], counts: [0, 1, 0] });
    const stray: Rows = [[0, 'start'], [3, END], [3, 'P'], [6, END], [6, END], [9, 'stop']];
    expect(run(stray, change('id:3', 'Q')))
      .toMatchObject({ data: [[3, END], [3, 'Q'], [6, END], [6, END]], counts: [0, 1, 0] });
  });

  it('fins répétées entre deux états devenus identiques : toutes partent', () => {
    const rows: Rows = [[0, 'start'], [1, 'P'], [3, END], [3, END], [3, 'Q'], [9, 'stop']];
    expect(run(rows, change('id:5', 'P'))).toMatchObject({ data: [[1, 'P']], counts: [0, 0, 3] });
  });

  it('garde une répétition déjà présente', () => {
    const rows: Rows = [[0, 'start'], [1, 'A'], [3, 'A'], [5, 'B'], [8, 'C']];
    expect(run(rows, change('id:4', 'C'))).toMatchObject({ data: [[1, 'A'], [3, 'A'], [5, 'C']], counts: [0, 1, 1] });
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
    expect(run(LIEU, change(6, 'A'))).toEqual({
      data: [[2, 'A'], [5, 'B'], [6, 'A'], [8, 'C']],
      counts: [1, 0, 0],
      params: { observable: 'A', previousObservable: 'B', fromMs: at(6), toMs: at(8) },
      follow: [],
    });
    expect(run([[0, 'start'], [1, 'P'], [5, END], [9, 'stop']], change(3, 'Q', 'poste')).data)
      .toEqual([[1, 'P'], [3, 'Q'], [5, END]]);
  });

  it('l’état suivant identique se fond dans le nouveau', () => {
    expect(run([[0, 'start'], [2, 'A'], [8, 'C'], [20, 'stop']], change(6, 'C')))
      .toMatchObject({ data: [[2, 'A'], [6, 'C']], counts: [1, 0, 1] });
  });

  it('à la fin explicite d’un état identique, celui-ci continue', () => {
    expect(run([[0, 'start'], [1, 'P'], [5, END], [8, 'Q'], [9, 'stop']], change(5, 'P', 'poste')))
      .toMatchObject({ data: [[1, 'P'], [8, 'Q']], counts: [0, 0, 1] });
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

  it('les deux états qui se rejoignent, s’ils sont identiques, n’en font qu’un', () => {
    expect(run([[0, 'start'], [2, 'A'], [5, 'B'], [8, 'A'], [9, 'C']], remove('id:3')))
      .toMatchObject({ data: [[2, 'A'], [9, 'C']], counts: [0, 0, 2] });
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

  /** Une à deux séances, pauses comprises ; plusieurs relevés d'une catégorie peuvent partager un instant. */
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
      for (let chance = 0.35; next() < chance; chance = 0.15) rows.push([instant, pick(['A', 'B', 'C'])]);
      for (let chance = 0.35; next() < chance; chance = 0.15) rows.push([instant, pick(['P', 'Q', 'R', END])]);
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
    switch (int(0, 8)) {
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
      case 6: return { kind: 'delete-segment', segmentId };
      case 7: return { kind: 'add-event', categoryId: 'evt', observableName: pick(['X', 'Y']), atMs: time() };
      default: return { kind: 'delete-event', markId };
    }
  }

  const isMarker = (reading: IReading) => reading.type !== ReadingTypeEnum.DATA;

  /** Première incohérence trouvée, `null` s'il n'y en a pas (sans `expect` : des milliers d'appels). */
  function inconsistency(readings: IReading[]): string | null {
    const { ranges, spans, marks, segments } = buildAdjustModel(readings, PROTOCOL);
    const reversed = ranges.categories.flatMap((category) => category.ranges)
      .some((range) => range.end && range.end.getTime() < range.start.getTime());
    if (reversed) return 'plage inversée';
    const outside = readings.some((reading) => {
      const ms = reading.dateTime.getTime();
      return !isMarker(reading) && !spans.some(({ startMs, endMs }) => startMs <= ms && (endMs === null || ms <= endMs));
    });
    if (outside) return 'relevé hors séance';
    if (marks.some((mark) => mark.minMs > mark.atMs || mark.atMs > mark.maxMs)) return 'bornes d’un repère';
    if (segments.some((segment) => segment.minDeltaMs > 0 || segment.maxDeltaMs < 0)) return 'bornes d’un segment';
    return null;
  }

  /** Relevés que l'action vise elle-même à supprimer. */
  function targetsOf(before: IReading[], action: AdjustAction): Array<string | null> {
    if (action.kind === 'delete-event') return [action.markId];
    if (action.kind !== 'delete-segment') return [];
    const range = buildAdjustModel(before, PROTOCOL).ranges.categories
      .flatMap((category) => category.ranges).find(({ id }) => id === action.segmentId);
    return [action.segmentId, range?.endKind === 'explicit' ? range.endReadingId : null];
  }

  /**
   * Une suppression non visée ne se justifie que par une répétition : sans elle,
   * deux états identiques se toucheraient à cet instant, et l'un d'eux n'y était
   * pas déjà répété. Rend le premier relevé supprimé sans raison.
   */
  function unjustifiedDelete(before: IReading[], operations: readonly ReadingBatchOperation[], action: AdjustAction): string | null {
    const targets = targetsOf(before, action);
    const isUntargeted = (operation: ReadingBatchOperation) =>
      operation.type === 'delete' && !targets.includes(operation.readingId);
    const untargeted = operations.filter(isUntargeted);
    if (untargeted.length === 0) return null;
    // Reprise d'un état à l'instant même de sa fin : rien n'est créé, la fin part.
    const resumed = action.kind === 'switch-from' && !operations.some(({ type }) => type === 'create');
    const { readings } = applyBatch(before, action.kind === 'change-observable'
      ? [{ type: 'update', readingId: action.segmentId, patch: { name: action.observableName } }]
      : operations.filter((operation) => !isUntargeted(operation)));
    const { stops, categories } = buildAdjustModel(readings, PROTOCOL).ranges;
    const repeatedAt = new Set(categories.flatMap(({ ranges }) => ranges.slice(1).flatMap((range, index) => {
      const ms = range.start.getTime();
      const touches = ranges[index].end?.getTime() === ms && !stops.some((stop) => stop.at.getTime() === ms);
      return touches && ranges[index].observableName === range.observableName ? [ms] : [];
    })));
    const wrong = untargeted.find((operation) => {
      const reading = before.find(({ id }) => operation.type === 'delete' && operation.readingId === `id:${id}`);
      const ms = reading?.dateTime.getTime() ?? NaN;
      return resumed ? reading?.name !== END || ms !== action.atMs : !repeatedAt.has(ms);
    });
    return wrong ? JSON.stringify(wrong) : null;
  }

  /** Annule puis rétablit l'action. Rend l'étape qui ne redonne pas les plages attendues. */
  function brokenHistory(before: IReading[], operations: readonly ReadingBatchOperation[]): string | null {
    const written = applyBatch(before, operations);
    let { readings } = written;
    const expected = { undo: rangesOf(before), redo: rangesOf(readings) };
    let history = pushHistory(createHistory(), {
      id: 'h', at: 0, label: { code: 'test', counts: { created: 0, updated: 0, deleted: 0 }, params: {} },
      readings: buildReadingsChange(before, operations, written.createdRefs),
    });
    for (const direction of ['undo', 'redo', 'undo', 'redo'] as HistoryDirection[]) {
      const step = planHistoryStep(history, direction, readings);
      if (!step.ok) return `${direction} : ${step.reason}`;
      const result = applyBatch(readings, step.operations);
      readings = result.readings;
      history = commitHistoryStep(history, direction, result.createdRefs);
      if (rangesOf(readings) !== expected[direction]) return `${direction} : plages différentes`;
    }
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
            : inconsistency(readings)
              ?? unjustifiedDelete(before, result.operations, action)
              ?? brokenHistory(before, result.operations);
        if (problem) throw new Error(`${problem} : graine ${seed}, ${JSON.stringify(action)} sur ${JSON.stringify(before)}`);
      }
    }
    expect(Object.keys(accepted)).toHaveLength(7);
    for (const count of Object.values(accepted)) expect(count).toBeGreaterThan(200);
  });
});
