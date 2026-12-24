import { ProtocolItemTypeEnum, ReadingTypeEnum } from '../../enums';
import type { ReadingBatchOperation } from '../../graph-adjust';
import {
  diffWithOriginal,
  freezeOriginalReadings,
  planRestoreOriginal,
  readAdjustmentConsent,
  readOriginalReadings,
  stripOriginalReadings,
  writeAdjustmentConsent,
  type OriginalReading,
} from '../../original-readings';
import type { IProtocolItem, IReading } from '../../types';
import { readingsToRanges } from '../../utils/state-ranges';

const T0 = Date.parse('2026-12-24T14:00:00.000Z');
const NOW = new Date('2026-12-24T14:42:10.000Z');
const { START, STOP, DATA, PAUSE_START, PAUSE_END } = ReadingTypeEnum;

let nextId = 1;
const reading = (type: ReadingTypeEnum, seconds: number, name: string | null = null, extra: Partial<IReading> = {}): IReading =>
  ({ id: nextId++, type, name, dateTime: new Date(T0 + seconds * 1000), ...extra });

const sample = (): IReading[] => [
  reading(START, 0),
  reading(DATA, 1, 'Cuisine', { description: 'vu « de loin »', sortOrder: 3 }),
  reading(DATA, 1, 'Cuisine', { description: '' }),
  reading(DATA, 1, 'Cuisine'),
  reading(PAUSE_START, 2),
  reading(PAUSE_END, 3),
  reading(DATA, 4, '__proto__'),
  reading(DATA, 5, ''),
  reading(STOP, 9, 'Fin'),
];

const freeze = (readings: IReading[]): OriginalReading[] => {
  const snapshot = readOriginalReadings({ originalReadings: freezeOriginalReadings(readings, NOW) });
  if (!snapshot) throw new Error('copie illisible');
  return snapshot.readings;
};

/** Interprète un lot comme le ferait l'API. */
function apply(readings: IReading[], operations: ReadingBatchOperation[]): IReading[] {
  let result = readings.map((item) => ({ ...item }));
  for (const operation of operations) {
    if (operation.type === 'delete') {
      const before = result.length;
      result = result.filter((item) => `id:${item.id}` !== operation.readingId);
      if (result.length !== before - 1) throw new Error(`relevé absent : ${operation.readingId}`);
    } else if (operation.type === 'create') {
      result.push({ id: nextId++, ...operation.reading, type: operation.reading.type as ReadingTypeEnum });
    } else {
      const target = result.find((item) => `id:${item.id}` === operation.readingId);
      if (!target) throw new Error(`relevé absent : ${operation.readingId}`);
      Object.assign(target, operation.patch);
    }
  }
  return result;
}

const contents = (readings: IReading[]) => readings
  .map((item) => JSON.stringify([item.type, item.name || null, item.dateTime.getTime(), item.description || null]))
  .sort();

describe('copie des relevés d’origine', () => {
  it('a la forme compacte prévue', () => {
    const stored = freezeOriginalReadings(
      [reading(START, 0), reading(DATA, 4, 'Cuisine'), reading(DATA, 5, 'Cuisine', { description: 'x', sortOrder: 2 })], NOW,
    );
    expect(stored).toEqual({ v: 1, frozenAt: NOW.toISOString(), count: 3, readings: expect.any(String) });
    expect(JSON.parse(stored.readings as string)).toEqual({
      names: ['Cuisine'],
      rows: [['start', null, T0, null, 0], ['data', 0, T0 + 4000, null, 1], ['data', 0, T0 + 5000, 'x', 2]],
    });
  });

  it('aller-retour, après un passage par JSON', () => {
    const readings = sample();
    const meta = JSON.parse(JSON.stringify({ originalReadings: freezeOriginalReadings(readings, NOW) }));
    const snapshot = readOriginalReadings(meta);
    expect(snapshot?.frozenAt).toEqual(NOW);
    expect(snapshot?.readings).toEqual(readings.map((item, index) => ({
      type: item.type, name: item.name || null, ms: item.dateTime.getTime(),
      description: item.description || null, sortOrder: index,
    })));
    expect(freeze([])).toEqual([]);
  });

  it('accepte des dates en texte et laisse de côté une date illisible', () => {
    const text = { ...reading(DATA, 1, 'A'), dateTime: new Date(T0).toISOString() as unknown as Date };
    const invalid = { ...reading(DATA, 1, 'B'), dateTime: new Date(Number.NaN) };
    expect(freeze([text, invalid])).toEqual([{ type: 'data', name: 'A', ms: T0, description: null, sortOrder: 0 }]);
    expect(diffWithOriginal(freeze([text, invalid]), [text, invalid])).toEqual({ kept: 1, missing: [], extra: [], reordered: false });
  });

  it('toute forme invalide se lit null, sans exception', () => {
    const valid = freezeOriginalReadings(sample(), NOW);
    const rows = (row: unknown) => ({ ...valid, count: 1, readings: JSON.stringify({ names: ['A'], rows: [row] }) });
    expect(readOriginalReadings({ originalReadings: rows(['data', 0, T0, null, null]) })).not.toBeNull();
    for (const stored of [
      undefined, null, 3, 'x', [], {},
      { ...valid, v: 2 }, { ...valid, v: undefined }, { ...valid, frozenAt: 'hier' }, { ...valid, frozenAt: null },
      { ...valid, count: 1 }, { ...valid, readings: '{' }, { ...valid, readings: 'null' }, { ...valid, readings: [] },
      { ...valid, readings: '{"names":[]}' },
      rows(null), rows([]), rows(['autre', 0, T0, null, null]), rows(['data', 1, T0, null, null]),
      rows(['data', 'length', T0, null, null]), rows(['data', 0, '1', null, null]), rows(['data', 0, 1e300, null, null]),
      rows(['data', 0, T0, 4, null]), rows(['data', 0, T0, null, 'x']),
    ]) {
      expect(readOriginalReadings({ originalReadings: stored })).toBeNull();
    }
    for (const meta of [undefined, null, [], 'meta', 1]) expect(readOriginalReadings(meta)).toBeNull();
  });

  it('stripOriginalReadings retire la seule copie, sans modifier l’objet reçu', () => {
    const meta = { endRequired: true, originalReadings: { v: 1 } };
    expect(stripOriginalReadings(meta)).toEqual({ endRequired: true });
    expect(meta.originalReadings).toEqual({ v: 1 });
    const without = { a: 1 };
    expect(stripOriginalReadings(without)).toBe(without);
    expect(stripOriginalReadings(null)).toBeNull();
    expect(stripOriginalReadings(undefined)).toBeUndefined();
  });
});

describe('différences et rétablissement', () => {
  it('rien à faire sur des relevés identiques, même réimportés avec d’autres identifiants', () => {
    const readings = sample();
    const reimported = readings.map((item) => ({ ...item, id: nextId++, sortOrder: nextId, description: item.description ?? '' }));
    expect(diffWithOriginal(freeze(readings), reimported)).toEqual({ kept: readings.length, missing: [], extra: [], reordered: false });
    expect(planRestoreOriginal(freeze(readings), reimported)).toEqual([]);
  });

  it('compte les doublons autant de fois qu’ils existent', () => {
    const a = reading(DATA, 1, 'A');
    const b = reading(DATA, 1, 'A');
    const one = diffWithOriginal(freeze([a, b]), [b]);
    expect([one.kept, one.missing.length, one.extra.length]).toEqual([1, 1, 0]);
    const two = diffWithOriginal(freeze([a]), [a, b]);
    expect(two).toEqual({ kept: 1, missing: [], extra: [{ ref: `id:${b.id}`, reading: b }], reordered: false });
  });

  it('chaque champ du contenu compte', () => {
    const base = reading(DATA, 1, 'A', { description: 'd' });
    for (const patch of [{ type: STOP }, { name: 'B' }, { name: null }, { dateTime: new Date(T0 + 1001) }, { description: null }]) {
      const diff = diffWithOriginal(freeze([base]), [{ ...base, ...patch }]);
      expect([diff.kept, diff.missing.length, diff.extra.length]).toEqual([0, 1, 1]);
    }
  });

  it('appliquer le plan redonne exactement le jeu d’origine, sans toucher aux relevés identiques', () => {
    const origin = sample();
    const current = [
      ...origin.slice(0, 2),
      { ...origin[2], dateTime: new Date(T0 + 1500) },
      ...origin.slice(4, 7),
      reading(DATA, 6, 'Ajouté'),
      { ...origin[8], dateTime: new Date(T0 + 20_000) },
    ];
    const operations = planRestoreOriginal(freeze(origin), current);
    const keys = operations.flatMap((operation) => (operation.type === 'create' ? [operation.key] : []));
    expect(new Set(keys).size).toBe(keys.length);
    expect(operations.filter((operation) => operation.type === 'delete')).toHaveLength(3);
    expect(keys).toHaveLength(4);
    const restored = apply(current, operations);
    expect(contents(restored)).toEqual(contents(origin));
    expect(restored.slice(0, 2)).toEqual(origin.slice(0, 2));
    expect(planRestoreOriginal(freeze(origin), restored)).toEqual([]);
  });

  it('recrée un relevé avec son ordre et sa description, et sait tout recréer', () => {
    const origin = sample();
    const operations = planRestoreOriginal(freeze(origin), []);
    expect(operations[1]).toEqual({
      type: 'create', key: 'original:1',
      reading: { type: 'data', name: 'Cuisine', dateTime: new Date(T0 + 1000), description: 'vu « de loin »', sortOrder: 0 },
    });
    expect(contents(apply([], operations))).toEqual(contents(origin));
  });
});

describe('ordre au même instant', () => {
  const observables = (...names: string[]): IProtocolItem[] =>
    names.map((name) => ({ id: name, name, type: ProtocolItemTypeEnum.Observable }));
  const together: IProtocolItem[] =
    [{ id: 'c', name: 'Lieu', type: ProtocolItemTypeEnum.Category, children: observables('A', 'B', 'C') }];
  const apart: IProtocolItem[] = [
    { id: 'c', name: 'Lieu', type: ProtocolItemTypeEnum.Category, children: observables('A') },
    { id: 'd', name: 'Poste', type: ProtocolItemTypeEnum.Category, children: observables('B', 'C') },
  ];
  const ranges = (readings: IReading[]) => readingsToRanges(readings, together).categories[0].ranges
    .map(({ observableName, start, end }) => [observableName, start.getTime() - T0, end && end.getTime() - T0]);
  const origin = () => [reading(START, 0), reading(DATA, 2, 'A'), reading(DATA, 2, 'B'), reading(DATA, 6, 'C'), reading(STOP, 9)];

  it('« Rétablir » après un déplacement ou une suppression redonne les plages de départ', () => {
    for (const change of [
      (item: IReading) => [{ ...item, dateTime: new Date(T0 + 1000) }],
      () => [],
    ]) {
      for (const name of ['A', 'B']) {
        const readings = origin();
        const current = readings.flatMap((item) => (item.name === name ? change(item) : [item]));
        const restored = apply(current, planRestoreOriginal(freeze(readings), current));
        expect(ranges(restored)).toEqual(ranges(readings));
        expect(planRestoreOriginal(freeze(readings), restored)).toEqual([]);
      }
    }
  });

  it('mêmes relevés dans un autre ordre : signalé si les plages changent, et remis', () => {
    const readings = origin();
    const swapped = readings.map((item) => (item.name === 'A' ? { ...item, sortOrder: 1e9 } : item));
    const original = freeze(readings);
    expect(diffWithOriginal(original, swapped, together)).toEqual({ kept: 5, missing: [], extra: [], reordered: true });
    expect(diffWithOriginal(original, swapped, apart).reordered).toBe(false);
    expect(diffWithOriginal(original, swapped).reordered).toBe(true);
    const restored = apply(swapped, planRestoreOriginal(original, swapped));
    expect(ranges(restored)).toEqual(ranges(readings));
    expect(diffWithOriginal(original, restored, together).reordered).toBe(false);
  });
});

it('un nom vide et un nom absent sont le même nom', () => {
  const stop = reading(STOP, 9, '');
  expect(diffWithOriginal(freeze([stop]), [{ ...stop, name: null }]))
    .toEqual({ kept: 1, missing: [], extra: [], reordered: false });
  const [stored] = freeze([stop]);
  expect(diffWithOriginal([{ ...stored, name: '' }], [{ ...stop, name: null }]).kept).toBe(1);
});

describe('acceptation de l’avertissement', () => {
  it('aller-retour', () => {
    const readingsAdjustment = writeAdjustmentConsent(NOW);
    expect(readingsAdjustment).toEqual({ v: 1, acceptedAt: NOW.toISOString() });
    expect(readAdjustmentConsent({ readingsAdjustment })).toEqual({ acceptedAt: NOW });
  });

  it('absente ou invalide : null', () => {
    for (const meta of [undefined, null, [], 'x', {}]) expect(readAdjustmentConsent(meta)).toBeNull();
    for (const stored of [null, true, 'x', {}, { v: 1 }, { v: 1, acceptedAt: 'hier' }, { v: 1, acceptedAt: 3 }, { v: 2, acceptedAt: NOW.toISOString() }]) {
      expect(readAdjustmentConsent({ readingsAdjustment: stored })).toBeNull();
    }
  });
});
