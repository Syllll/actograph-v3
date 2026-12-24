import { ProtocolItemActionEnum, ProtocolItemTypeEnum, ReadingTypeEnum } from '../../enums';
import type { ReadingBatchOperation } from '../../graph-adjust';
import type { IProtocolItem, IReading } from '../../types';
import { sortReadingsByTime } from '../../utils/reading-order';
import { readingsToRanges } from '../../utils/state-ranges';

/** Protocole et relevés inventés ; une unité de temps = une seconde. */
export const T0 = Date.parse('2026-12-24T10:00:00.000Z');
export const at = (seconds: number): number => T0 + seconds * 1000;
export const seconds = (ms: number): number => (ms - T0) / 1000;
export const END = 'Fin · Poste';

const observable = (name: string, meta?: Record<string, unknown>): IProtocolItem =>
  ({ id: `o-${name}`, name, type: ProtocolItemTypeEnum.Observable, meta });

/** « lieu » : états sans fin explicite ; « poste » : avec ; « evt » : événements. */
export const PROTOCOL: IProtocolItem[] = [
  {
    id: 'lieu', name: 'Lieu', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Continuous,
    children: [observable('A'), observable('B'), observable('C')],
  },
  {
    id: 'poste', name: 'Poste', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Continuous,
    meta: { explicitEnd: true },
    children: [observable('P'), observable('Q'), observable('R'), observable(END, { role: 'stateEnd' })],
  },
  {
    id: 'evt', name: 'Événements', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Discrete,
    children: [observable('X'), observable('Y')],
  },
];

const TYPES: Record<string, ReadingTypeEnum> = {
  start: ReadingTypeEnum.START,
  stop: ReadingTypeEnum.STOP,
  pause: ReadingTypeEnum.PAUSE_START,
  resume: ReadingTypeEnum.PAUSE_END,
};

/** Relevés dans l'ordre donné, identifiants 1, 2, 3… */
export function readingsOf(...rows: Array<[number, string]>): IReading[] {
  return rows.map(([time, name], index) => ({
    id: index + 1,
    type: TYPES[name] ?? ReadingTypeEnum.DATA,
    name: TYPES[name] ? null : name,
    description: null,
    dateTime: new Date(at(time)),
    sortOrder: null,
  }));
}

let nextId = 1000;

/** Interprète un lot comme le ferait l'API ; rend aussi les références créées. */
export function applyBatch(
  readings: readonly IReading[],
  operations: readonly ReadingBatchOperation[],
): { readings: IReading[]; createdRefs: Record<string, string> } {
  const byRef = new Map(readings.map((reading) => [`id:${reading.id}`, { ...reading }]));
  const createdRefs: Record<string, string> = {};
  for (const operation of operations) {
    if (operation.type === 'create') {
      if (createdRefs[operation.key]) throw new Error(`clé en double : ${operation.key}`);
      const id = nextId++;
      const { type, name, dateTime, description = null, sortOrder = null } = operation.reading;
      byRef.set(`id:${id}`, { id, type: type as ReadingTypeEnum, name, dateTime, description, sortOrder });
      createdRefs[operation.key] = `id:${id}`;
      continue;
    }
    const target = byRef.get(operation.readingId);
    if (!target) throw new Error(`relevé absent : ${operation.readingId}`);
    if (operation.type === 'delete') byRef.delete(operation.readingId);
    else Object.assign(target, operation.patch);
  }
  return { readings: [...byRef.values()], createdRefs };
}

/** Contenu des relevés dans leur ordre, sans identifiant ni `sortOrder` : seul l'ordre obtenu compte. */
export const contents = (readings: readonly IReading[]): string[] => sortReadingsByTime(readings)
  .map((reading) => JSON.stringify([
    reading.dateTime.getTime(), reading.type, reading.name ?? null, reading.description ?? null,
  ]));

/** Relevés de données lisibles : `[secondes, nom]`, dans l'ordre du temps. */
export const timeline = (readings: readonly IReading[]): Array<[number, string]> => readings
  .filter((reading) => reading.type === ReadingTypeEnum.DATA)
  .map((reading): [number, string] => [seconds(reading.dateTime.getTime()), reading.name ?? ''])
  .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));

/** Plages de chaque catégorie, sans identifiant : ce que montre le graphe. */
export const rangesOf = (readings: readonly IReading[]): string => JSON.stringify(
  readingsToRanges(readings, PROTOCOL).categories.map(({ ranges }) =>
    ranges.map(({ observableName, start, end, endKind }) => [observableName, start, end, endKind])),
);
