import { ProtocolItemActionEnum, ProtocolItemTypeEnum, ReadingTypeEnum } from '../../enums';
import type { IProtocolItem, IReading } from '../../types';
import { normalizeReadingsView } from '../../utils/observation-graph-meta';
import {
  planRangeDelete,
  planRangeEdit,
  readingsToRanges,
  type RangeEditPlan,
  type RangeOperation,
  type StateRange,
} from '../../utils/state-ranges';

/** Protocole et relevés inventés ; une unité de temps = un jour. */
const DAY = 86_400_000;
const T0 = Date.parse('2020-01-01T12:00:00.000Z');
const at = (day: number) => new Date(T0 + day * DAY);
const END = 'Fin · Poste';

function protocol(explicitEnd: boolean): IProtocolItem[] {
  return [
    {
      id: 'poste',
      name: 'Poste',
      type: ProtocolItemTypeEnum.Category,
      action: ProtocolItemActionEnum.Continuous,
      meta: { group: 'Emploi', ...(explicitEnd ? { explicitEnd: true } : {}) },
      children: [
        { id: 'o-a', name: 'A', type: ProtocolItemTypeEnum.Observable },
        { id: 'o-b', name: 'B', type: ProtocolItemTypeEnum.Observable },
        { id: 'o-c', name: 'C', type: ProtocolItemTypeEnum.Observable },
        ...(explicitEnd
          ? [{ id: 'o-end', name: END, type: ProtocolItemTypeEnum.Observable, meta: { role: 'stateEnd' } }]
          : []),
      ],
    },
    {
      id: 'evt',
      name: 'Événements',
      type: ProtocolItemTypeEnum.Category,
      action: ProtocolItemActionEnum.Discrete,
      children: [{ id: 'o-x', name: 'X', type: ProtocolItemTypeEnum.Observable }],
    },
  ];
}

let nextId = 1;
const data = (day: number, name: string): IReading => ({ id: nextId++, type: ReadingTypeEnum.DATA, name, dateTime: at(day) });
const stop = (day: number): IReading => ({ id: nextId++, type: ReadingTypeEnum.STOP, name: 'STOP', dateTime: at(day) });

/** Applique les opérations à de vrais relevés, comme le ferait l'interface. */
function apply(readings: IReading[], operations: RangeOperation[]): IReading[] {
  let result = readings.map((reading) => ({ ...reading }));
  for (const operation of operations) {
    if (operation.type === 'delete') {
      result = result.filter((reading) => `id:${reading.id}` !== operation.readingId);
    } else if (operation.type === 'update') {
      const target = result.find((reading) => `id:${reading.id}` === operation.readingId);
      if (!target) throw new Error(`relevé absent : ${operation.readingId}`);
      if (operation.name !== undefined) target.name = operation.name;
      if (operation.dateTime) target.dateTime = operation.dateTime;
    } else {
      result.push({ id: nextId++, type: ReadingTypeEnum.DATA, name: operation.name, dateTime: operation.dateTime });
    }
  }
  return result;
}

const summary = (ranges: StateRange[]) => ranges.map((range) => [
  range.observableName,
  (range.start.getTime() - T0) / DAY,
  range.end ? (range.end.getTime() - T0) / DAY : null,
]);

function posteRanges(readings: IReading[], explicitEnd: boolean) {
  return readingsToRanges(readings, protocol(explicitEnd)).categories[0];
}

function operationsOf(plan: RangeEditPlan): RangeOperation[] {
  if (plan.ok) return plan.operations;
  if (plan.kind === 'conflict') return plan.adjustment.operations;
  throw new Error(`erreur inattendue : ${plan.error.code}`);
}

/** Vérifie que l'aperçu du plan correspond aux relevés réellement obtenus. */
function applyAndRead(readings: IReading[], plan: RangeEditPlan, explicitEnd: boolean) {
  return summary(posteRanges(apply(readings, operationsOf(plan)), explicitEnd).ranges);
}

describe('readingsToRanges', () => {
  it('découpe les états : suivant, fin explicite, STOP, ouvert', () => {
    const readings = [
      data(1, 'A'), data(3, 'B'), data(5, END), data(7, 'C'), stop(9), data(10, 'A'),
      data(2, 'X'), { id: nextId++, type: ReadingTypeEnum.DATA, name: '#note', dateTime: at(4) },
    ];
    const result = readingsToRanges(readings, protocol(true));
    expect(result.categories.map((category) => category.categoryId)).toEqual(['poste']);
    const poste = result.categories[0];
    expect(poste.group).toBe('Emploi');
    expect(poste.stateEndObservableName).toBe(END);
    expect(poste.observableNames).toEqual(['A', 'B', 'C']);
    expect(summary(poste.ranges)).toEqual([['A', 1, 3], ['B', 3, 5], ['C', 7, 9], ['A', 10, null]]);
    expect(poste.ranges.map((range) => range.endKind)).toEqual(['next', 'explicit', 'stop', 'open']);
    expect(poste.ranges[0].endReadingId).toBe(poste.ranges[1].startReadingId);
    expect(result.stops).toHaveLength(1);
  });

  it('range une fin isolée à part et fait passer une fin avant un état au même instant', () => {
    const poste = posteRanges([data(1, END), data(2, 'A'), data(4, 'B'), data(4, END)], true);
    expect(poste.strayEnds.map((stray) => (stray.at.getTime() - T0) / DAY)).toEqual([1]);
    expect(summary(poste.ranges)).toEqual([['A', 2, 4], ['B', 4, null]]);
    expect(poste.ranges[0].endKind).toBe('explicit');
  });
});

describe('planRangeEdit', () => {
  it('plage isolée sans fin : un seul relevé créé', () => {
    const readings: IReading[] = [];
    const plan = planRangeEdit(readingsToRanges(readings, protocol(false)), {
      categoryId: 'poste', observableName: 'A', start: at(1), end: null,
    });
    expect(plan).toMatchObject({ ok: true });
    expect(operationsOf(plan)).toEqual([
      { type: 'create', categoryId: 'poste', role: 'state', name: 'A', dateTime: at(1) },
    ]);
    expect(plan.ok && summary(plan.after)).toEqual([['A', 1, null]]);
  });

  it('plage isolée avec fin : relevé de fin si la catégorie a la fin explicite', () => {
    const plan = planRangeEdit(readingsToRanges([], protocol(true)), {
      categoryId: 'poste', observableName: 'A', start: at(1), end: at(4),
    });
    expect(operationsOf(plan).map((op) => op.type === 'create' && [op.role, op.name])).toEqual([
      ['state', 'A'], ['end', END],
    ]);
    expect(applyAndRead([], plan, true)).toEqual([['A', 1, 4]]);
  });

  it('une fin sans successeur exige la fin explicite (erreur typée)', () => {
    const plan = planRangeEdit(readingsToRanges([data(8, 'B')], protocol(false)), {
      categoryId: 'poste', observableName: 'A', start: at(1), end: at(4),
    });
    expect(plan).toEqual({ ok: false, kind: 'error', error: { code: 'explicit-end-required', categoryId: 'poste' } });
  });

  it('une fin égale au début d\'une plage existante ne crée pas de relevé de fin', () => {
    const readings = [data(8, 'B')];
    const plan = planRangeEdit(readingsToRanges(readings, protocol(false)), {
      categoryId: 'poste', observableName: 'A', start: at(1), end: at(8),
    });
    expect(plan.ok).toBe(true);
    expect(operationsOf(plan)).toHaveLength(1);
    expect(applyAndRead(readings, plan, false)).toEqual([['A', 1, 8], ['B', 8, null]]);
  });

  it('voisines des deux côtés : propose de les raccourcir', () => {
    const readings = [data(1, 'A'), data(3, END), data(5, 'B'), data(8, END)];
    const ranges = readingsToRanges(readings, protocol(true));
    const plan = planRangeEdit(ranges, { categoryId: 'poste', observableName: 'C', start: at(2), end: at(6) });
    if (plan.ok || plan.kind !== 'conflict') throw new Error('conflit attendu');
    expect(summary(plan.conflicts)).toEqual([['A', 1, 3], ['B', 5, 8]]);
    expect(plan.adjustment.kind).toBe('shorten');
    expect(plan.alternative).toBeUndefined();
    expect(summary(plan.adjustment.after)).toEqual([['A', 1, 2], ['C', 2, 6], ['B', 6, 8]]);
    expect(applyAndRead(readings, plan, true)).toEqual([['A', 1, 2], ['C', 2, 6], ['B', 6, 8]]);
  });

  it('plage englobée : retirée', () => {
    const readings = [data(1, 'A'), data(3, END), data(4, 'B'), data(5, END), data(6, 'C'), data(8, END)];
    const plan = planRangeEdit(readingsToRanges(readings, protocol(true)), {
      categoryId: 'poste', observableName: 'A', start: at(3), end: at(6),
    });
    if (plan.ok || plan.kind !== 'conflict') throw new Error('conflit attendu');
    expect(summary(plan.conflicts)).toEqual([['B', 4, 5]]);
    expect(applyAndRead(readings, plan, true)).toEqual([['A', 1, 3], ['A', 3, 6], ['C', 6, 8]]);
  });

  it('plage englobante : découpée en deux, ou seulement raccourcie en variante', () => {
    const readings = [data(1, 'A'), data(9, END)];
    const plan = planRangeEdit(readingsToRanges(readings, protocol(true)), {
      categoryId: 'poste', observableName: 'B', start: at(3), end: at(5),
    });
    if (plan.ok || plan.kind !== 'conflict') throw new Error('conflit attendu');
    expect(plan.adjustment.kind).toBe('split');
    expect(summary(plan.adjustment.before)).toEqual([['A', 1, 9]]);
    expect(summary(plan.adjustment.after)).toEqual([['A', 1, 3], ['B', 3, 5], ['A', 5, 9]]);
    expect(applyAndRead(readings, plan, true)).toEqual([['A', 1, 3], ['B', 3, 5], ['A', 5, 9]]);
    expect(plan.alternative?.kind).toBe('shorten');
    const shortened = apply(readings, plan.alternative?.operations ?? []);
    expect(summary(posteRanges(shortened, true).ranges)).toEqual([['A', 1, 3], ['B', 3, 5]]);
  });

  it('plage ouverte : la terminer par une plage suivante n\'est pas un conflit', () => {
    const readings = [data(1, 'A')];
    const ranges = readingsToRanges(readings, protocol(false));
    const plan = planRangeEdit(ranges, { categoryId: 'poste', observableName: 'B', start: at(5), end: null });
    expect(plan.ok).toBe(true);
    expect(applyAndRead(readings, plan, false)).toEqual([['A', 1, 5], ['B', 5, null]]);
    // Une plage fermée au milieu d'une plage ouverte la découpe : conflit.
    const closed = planRangeEdit(readingsToRanges(readings, protocol(true)), {
      categoryId: 'poste', observableName: 'B', start: at(5), end: at(7),
    });
    expect(closed.ok === false && closed.kind === 'conflict' && closed.adjustment.kind).toBe('split');
  });

  it('bornes égales ou inversées : erreurs typées', () => {
    const ranges = readingsToRanges([], protocol(true));
    expect(planRangeEdit(ranges, { categoryId: 'poste', observableName: 'A', start: at(2), end: at(2) }))
      .toMatchObject({ ok: false, kind: 'error', error: { code: 'empty-range' } });
    expect(planRangeEdit(ranges, { categoryId: 'poste', observableName: 'A', start: at(3), end: at(2) }))
      .toMatchObject({ ok: false, kind: 'error', error: { code: 'invalid-dates' } });
    expect(planRangeEdit(ranges, { categoryId: 'poste', observableName: END, start: at(1), end: null }))
      .toMatchObject({ ok: false, kind: 'error', error: { code: 'unknown-observable' } });
    expect(planRangeEdit(ranges, { categoryId: 'evt', observableName: 'X', start: at(1), end: null }))
      .toMatchObject({ ok: false, kind: 'error', error: { code: 'unknown-category' } });
    expect(planRangeEdit(ranges, { rangeId: 'id:999', categoryId: 'poste', observableName: 'A', start: at(1), end: null }))
      .toMatchObject({ ok: false, kind: 'error', error: { code: 'unknown-range' } });
  });

  it('début identique à un relevé existant : la plage remplace l\'existante, relevé réutilisé', () => {
    const readings = [data(1, 'A'), data(4, 'B')];
    const plan = planRangeEdit(readingsToRanges(readings, protocol(false)), {
      categoryId: 'poste', observableName: 'C', start: at(1), end: null,
    });
    if (plan.ok || plan.kind !== 'conflict') throw new Error('conflit attendu');
    expect(summary(plan.conflicts)).toEqual([['A', 1, 4]]);
    expect(plan.adjustment.operations).toEqual([{ type: 'update', readingId: `id:${readings[0].id}`, name: 'C' }]);
    expect(applyAndRead(readings, plan, false)).toEqual([['C', 1, 4], ['B', 4, null]]);
  });

  it('STOP global : une plage ne le traverse pas, une fin au STOP n\'a pas de relevé', () => {
    const readings = [data(1, 'A'), stop(10)];
    const ranges = readingsToRanges(readings, protocol(false));
    expect(planRangeEdit(ranges, { categoryId: 'poste', observableName: 'B', start: at(5), end: at(12) }))
      .toMatchObject({ ok: false, kind: 'error', error: { code: 'crosses-stop' } });
    const plan = planRangeEdit(ranges, { categoryId: 'poste', observableName: 'B', start: at(5), end: at(10) });
    expect(plan.ok).toBe(true);
    expect(operationsOf(plan)).toHaveLength(1);
    expect(applyAndRead(readings, plan, false)).toEqual([['A', 1, 5], ['B', 5, 10]]);
  });

  it('modifie une plage en réutilisant ses relevés', () => {
    const readings = [data(1, 'A'), data(3, END), data(6, 'B'), data(8, END)];
    const ranges = readingsToRanges(readings, protocol(true));
    const target = ranges.categories[0].ranges[1];
    const plan = planRangeEdit(ranges, {
      rangeId: target.id, categoryId: 'poste', observableName: 'C', start: at(5), end: at(9),
    });
    expect(plan.ok).toBe(true);
    expect(operationsOf(plan)).toEqual([
      { type: 'update', readingId: target.startReadingId, name: 'C', dateTime: at(5) },
      { type: 'update', readingId: target.endReadingId, dateTime: at(9) },
    ]);
    expect(applyAndRead(readings, plan, true)).toEqual([['A', 1, 3], ['C', 5, 9]]);
  });

  it('sans fin explicite, déplacer une plage allonge la précédente : conflit signalé', () => {
    const readings = [data(1, 'A'), data(3, 'B'), data(6, 'C')];
    const ranges = readingsToRanges(readings, protocol(false));
    const plan = planRangeEdit(ranges, {
      rangeId: ranges.categories[0].ranges[1].id, categoryId: 'poste', observableName: 'B', start: at(4), end: null,
    });
    if (plan.ok || plan.kind !== 'conflict') throw new Error('conflit attendu');
    expect(summary(plan.conflicts)).toEqual([['A', 1, 3]]);
    expect(applyAndRead(readings, plan, false)).toEqual([['A', 1, 4], ['B', 4, 6], ['C', 6, null]]);
  });
});

describe('planRangeDelete', () => {
  it('avec fin explicite, la plage précédente garde sa fin', () => {
    const readings = [data(1, 'A'), data(3, 'B'), data(5, END)];
    const ranges = readingsToRanges(readings, protocol(true));
    const plan = planRangeDelete(ranges, ranges.categories[0].ranges[1].id);
    expect(plan.ok).toBe(true);
    expect(applyAndRead(readings, plan, true)).toEqual([['A', 1, 3]]);
  });

  it('sans fin explicite, la plage précédente s\'allonge : à confirmer', () => {
    const readings = [data(1, 'A'), data(3, 'B'), data(5, 'C')];
    const ranges = readingsToRanges(readings, protocol(false));
    const plan = planRangeDelete(ranges, ranges.categories[0].ranges[1].id);
    if (plan.ok || plan.kind !== 'conflict') throw new Error('conflit attendu');
    expect(plan.adjustment.kind).toBe('extend');
    expect(summary(plan.adjustment.before)).toEqual([['A', 1, 3], ['B', 3, 5]]);
    expect(summary(plan.adjustment.after)).toEqual([['A', 1, 5]]);
    expect(applyAndRead(readings, plan, false)).toEqual([['A', 1, 5], ['C', 5, null]]);
  });

  it('dernière plage sans voisine : supprime son début et sa fin', () => {
    const readings = [data(1, 'A'), data(3, END)];
    const ranges = readingsToRanges(readings, protocol(true));
    const plan = planRangeDelete(ranges, ranges.categories[0].ranges[0].id);
    expect(plan).toEqual({
      ok: true,
      operations: [
        { type: 'delete', readingId: `id:${readings[0].id}` },
        { type: 'delete', readingId: `id:${readings[1].id}` },
      ],
      after: [],
    });
    expect(planRangeDelete(ranges, 'id:999')).toMatchObject({ ok: false, error: { code: 'unknown-range' } });
  });
});

describe('normalizeReadingsView', () => {
  it('vaut « readings » par défaut', () => {
    expect(normalizeReadingsView(undefined)).toBe('readings');
    expect(normalizeReadingsView('plages')).toBe('readings');
    expect(normalizeReadingsView('ranges')).toBe('ranges');
  });
});

describe('plage précédente terminée par la plage éditée', () => {
  const edit = (readings: IReading[], start: number, end: number) => {
    const ranges = readingsToRanges(readings, protocol(true));
    const edited = ranges.categories[0].ranges.find((range) => range.observableName === 'B') as StateRange;
    return planRangeEdit(ranges, { rangeId: edited.id, categoryId: 'poste', observableName: 'B', start: at(start), end: at(end) });
  };
  const contiguous = () => [data(0, 'A'), data(10, 'B'), data(20, END)];

  it('allonger la plage éditée ne crée ni conflit ni reprise', () => {
    const readings = contiguous();
    const plan = edit(readings, 10, 25);
    expect(plan.ok).toBe(true);
    expect(applyAndRead(readings, plan, true)).toEqual([['A', 0, 10], ['B', 10, 25]]);
  });

  it('retarder son début ne découpe pas la précédente', () => {
    const readings = contiguous();
    const plan = edit(readings, 12, 20);
    expect(applyAndRead(readings, plan, true)).toEqual([['A', 0, 12], ['B', 12, 20]]);
  });

  it('la déplacer à l’intérieur de la précédente laisse celle-ci finir à sa date', () => {
    const readings = contiguous();
    const plan = edit(readings, 2, 5);
    expect(plan).toMatchObject({ ok: false, kind: 'conflict', adjustment: { kind: 'split' } });
    expect(applyAndRead(readings, plan, true)).toEqual([['A', 0, 2], ['B', 2, 5], ['A', 5, 10]]);
  });

  it('garde une fin déjà notée à la jonction', () => {
    const readings = [data(0, 'A'), data(10, END), data(10, 'B'), data(20, END)];
    const plan = edit(readings, 10, 25);
    expect(plan.ok).toBe(true);
    expect(operationsOf(plan).map((operation) => operation.type)).toEqual(['update']);
  });
});
