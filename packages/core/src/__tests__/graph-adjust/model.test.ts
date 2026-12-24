import { buildAdjustModel, rangeOperationsToBatch, type AdjustModel } from '../../graph-adjust';
import { at, END, PROTOCOL, readingsOf, seconds } from './fixtures';

const model = (...rows: Array<[number, string]>) => buildAdjustModel(readingsOf(...rows), PROTOCOL);
const spans = (value: AdjustModel) => value.spans.map(({ startMs, endMs }) => [seconds(startMs), endMs === null ? null : seconds(endMs)]);
/** `[référence, sorte, observable, précédent, instant, borne basse, borne haute]` */
const marks = (value: AdjustModel) => value.marks.map((mark) => [
  mark.id, mark.kind, mark.observableName, mark.previousObservableName, seconds(mark.atMs), seconds(mark.minMs), seconds(mark.maxMs),
]);
const deltas = (value: AdjustModel) => value.segments.map((segment) =>
  [segment.id, segment.startMarkId, segment.endMarkId, segment.minDeltaMs / 1000, segment.maxDeltaMs / 1000]);

describe('intervalles', () => {
  it.each([
    ['séance avec Fin', [[0, 'start'], [10, 'stop']], [[0, 10]]],
    ['sans Fin', [[0, 'start'], [4, 'A']], [[0, null]]],
    ['avec pauses', [[0, 'start'], [3, 'pause'], [5, 'resume'], [10, 'stop']], [[0, 3], [5, 10]]],
    ['pause sans reprise', [[0, 'start'], [3, 'pause'], [10, 'stop']], [[0, 3]]],
    ['pause de durée nulle', [[0, 'start'], [3, 'pause'], [3, 'resume'], [10, 'stop']], [[0, 10]]],
    ['deux séances', [[0, 'start'], [5, 'stop'], [8, 'start'], [9, 'pause'], [11, 'resume']], [[0, 5], [8, 9], [11, null]]],
    ['reprise hors séance, Début répété', [[0, 'resume'], [1, 'start'], [2, 'start'], [5, 'stop'], [6, 'resume']], [[1, 5]]],
    ['sans Début', [[4, 'A'], [10, 'stop']], []],
  ] as Array<[string, Array<[number, string]>, unknown]>)('%s', (_label, rows, expected) => {
    expect(spans(model(...rows))).toEqual(expected);
  });
});

describe('repères', () => {
  it('changements : entre les voisins, à 1 ms, et dans la séance', () => {
    expect(marks(model([0, 'start'], [2, 'A'], [5, 'B'], [8, 'A'], [10, 'stop']))).toEqual([
      ['id:2', 'change', 'A', null, 2, 0, 4.999],
      ['id:3', 'change', 'B', 'A', 5, 2.001, 7.999],
      ['id:4', 'change', 'A', 'B', 8, 5.001, 9.999],
    ]);
  });

  it('une pause arrête le déplacement à son bord', () => {
    expect(marks(model([0, 'start'], [2, 'A'], [4, 'pause'], [6, 'resume'], [7, 'B'], [10, 'stop']))).toEqual([
      ['id:2', 'change', 'A', null, 2, 0, 4],
      ['id:5', 'change', 'B', 'A', 7, 6, 9.999],
    ]);
  });

  it('sans Fin, le dernier changement n’a pas de borne haute', () => {
    expect(model([0, 'start'], [2, 'A']).marks[0].maxMs).toBe(Infinity);
  });

  it('fins explicites : jusqu’à Fin comprise ; le vide qui suit n’a pas d’état précédent', () => {
    expect(marks(model([0, 'start'], [1, 'P'], [3, END], [5, 'Q'], [7, END], [10, 'stop']))).toEqual([
      ['id:2', 'change', 'P', null, 1, 0, 2.999],
      ['id:3', 'end', 'P', null, 3, 1.001, 4.999],
      ['id:4', 'change', 'Q', null, 5, 3.001, 6.999],
      ['id:5', 'end', 'Q', null, 7, 5.001, 10],
    ]);
  });

  it('une fin et un état au même instant : bornés du côté où ils se touchent', () => {
    expect(marks(model([0, 'start'], [1, 'P'], [3, END], [3, 'Q'], [10, 'stop']))).toEqual([
      ['id:2', 'change', 'P', null, 1, 0, 2.999],
      ['id:3', 'end', 'P', null, 3, 1.001, 3],
      ['id:4', 'change', 'Q', 'P', 3, 3, 9.999],
    ]);
  });

  it('une fin qui ne termine rien n’est pas une cible, mais borne ses voisins', () => {
    expect(marks(model([0, 'start'], [2, END], [4, 'P'], [10, 'stop']))).toEqual([
      ['id:3', 'change', 'P', null, 4, 2.001, 9.999],
    ]);
  });

  it('événements : tout l’intervalle, sans borne entre eux', () => {
    expect(marks(model([0, 'start'], [1, 'X'], [2, 'Y'], [4, 'pause'], [6, 'resume'], [7, 'X'], [10, 'stop']))).toEqual([
      ['id:2', 'event', 'X', null, 1, 0, 4],
      ['id:3', 'event', 'Y', null, 2, 0, 4],
      ['id:6', 'event', 'X', null, 7, 6, 10],
    ]);
  });

  it('hors de tout intervalle : non déplaçable', () => {
    const value = model([0, 'A'], [1, 'X'], [2, 'start'], [4, 'pause'], [5, 'B'], [6, 'resume'], [10, 'stop'], [12, 'Y']);
    expect(value.marks.map((mark) => mark.minMs === mark.atMs && mark.maxMs === mark.atMs)).toEqual([true, true, true, true]);
    expect(value.segments.map((segment) => [segment.minDeltaMs, segment.maxDeltaMs])).toEqual([[0, 0], [0, 0]]);
  });

  it('deux séances : pas de repère d’état précédent par-dessus Fin', () => {
    expect(marks(model([0, 'start'], [2, 'A'], [5, 'stop'], [8, 'start'], [8, 'B'], [12, 'stop']))).toEqual([
      ['id:2', 'change', 'A', null, 2, 0, 4.999],
      ['id:5', 'change', 'B', null, 8, 8, 11.999],
    ]);
  });
});

describe('segments', () => {
  it('le début et la fin gardent leur écart, entre les relevés qui les entourent', () => {
    expect(deltas(model([0, 'start'], [2, 'A'], [5, 'B'], [6, 'C'], [10, 'stop']))).toEqual([
      ['id:2', 'id:2', 'id:3', -2, 0.999],
      ['id:3', 'id:3', 'id:4', -2.999, 3.999],
      ['id:4', 'id:4', null, -0.999, 3.999],
    ]);
  });

  it('à cheval sur une pause : chaque bout reste dans son intervalle', () => {
    expect(deltas(model([0, 'start'], [2, 'P'], [4, 'pause'], [6, 'resume'], [7, END], [20, 'stop']))).toEqual([
      ['id:2', 'id:2', 'id:5', -1, 2],
    ]);
  });
});

it('catégories : observables d’état ou d’événement, sans la fin', () => {
  expect(model().categories).toEqual([
    { categoryId: 'lieu', continuous: true, observableNames: ['A', 'B', 'C'] },
    { categoryId: 'poste', continuous: true, observableNames: ['P', 'Q', 'R'] },
    { categoryId: 'evt', continuous: false, observableNames: ['X', 'Y'] },
  ]);
});

it('rangeOperationsToBatch : état et fin deviennent des relevés de données, clés uniques', () => {
  const dateTime = new Date(at(1));
  expect(rangeOperationsToBatch([
    { type: 'delete', readingId: 'id:1' },
    { type: 'update', readingId: 'id:2', name: 'B' },
    { type: 'update', readingId: 'id:3', dateTime },
    { type: 'create', categoryId: 'poste', role: 'state', name: 'P', dateTime },
    { type: 'create', categoryId: 'poste', role: 'end', name: END, dateTime },
  ])).toEqual([
    { type: 'delete', readingId: 'id:1' },
    { type: 'update', readingId: 'id:2', patch: { name: 'B' } },
    { type: 'update', readingId: 'id:3', patch: { dateTime } },
    { type: 'create', key: 'new:3', reading: { type: 'data', name: 'P', dateTime } },
    { type: 'create', key: 'new:4', reading: { type: 'data', name: END, dateTime } },
  ]);
});
