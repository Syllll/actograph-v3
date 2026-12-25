/**
 * Remplace ce qu'une catégorie d'états contient entre deux instants. L'état
 * d'avant dure jusqu'à la première ligne envoyée, et celui qui était en cours à
 * la fin de la période reprend à cet instant.
 *
 * Le plan est celui de `@actograph/core` pour une seule plage qui couvrirait
 * toute la période (découpe, reprise, fin explicite, Fin de séance) : son début
 * est ensuite remplacé par les lignes envoyées.
 */
import {
  isStateEndObservable,
  planRangeEdit,
  readingsToRanges,
  type IProtocolItem,
  type RangeEditErrorCode,
  type RangeOperation,
} from '@actograph/core';
import type { SnapshotReading } from '../../contracts/snapshot';
import { toCoreReadings } from '../read/chronicle-view';
import { isData, msOf } from './readings-draft';
import type { LoadedChronicle } from './snapshot-codec';

export interface RangeRow {
  ms: number;
  name: string;
  description: string | null;
}

export interface RangeReplacement {
  removed: Set<number>;
  /** `sent` : ligne de l'envoi ; sinon, reprise ou fin de l'état d'après. */
  placed: Array<RangeRow & { id?: number; sent?: boolean }>;
  /** La dernière ligne dure jusqu'à l'état suivant : aucun moyen de l'arrêter. */
  openEnd: boolean;
}

export type RangeRefusal = 'empty' | RangeEditErrorCode;

const rowId = (ref: string) => Number(ref.slice('id:'.length));

export function planReplacement(
  chronicle: LoadedChronicle,
  readings: readonly SnapshotReading[],
  items: readonly IProtocolItem[],
  category: IProtocolItem,
  period: { fromMs: number; toMs: number },
  rows: readonly RangeRow[],
): RangeReplacement | RangeRefusal {
  const { fromMs, toMs } = period;
  const placeholder = (category.children ?? []).find(
    (child) => child.name && !isStateEndObservable(child),
  );
  if (!placeholder) return 'empty';
  const ranges = readingsToRanges(
    toCoreReadings({ ...chronicle, readings: readings as SnapshotReading[] }),
    items,
  );
  const edit = {
    categoryId: category.id,
    observableName: placeholder.name,
    start: new Date(fromMs),
    end: new Date(toMs),
  };
  let plan = planRangeEdit(ranges, edit);
  let openEnd = false;
  if (
    !plan.ok &&
    plan.kind === 'error' &&
    plan.error.code === 'explicit-end-required'
  ) {
    // Aucun état n'était en cours à la fin, et la catégorie n'a pas de quoi en
    // terminer un : la dernière ligne court jusqu'à l'état suivant.
    plan = planRangeEdit(ranges, { ...edit, end: null });
    openEnd = rows.length > 0;
  }
  if (!plan.ok && plan.kind === 'error') return plan.error.code;
  const operations: RangeOperation[] = plan.ok
    ? plan.operations
    : plan.adjustment.operations;

  const result: RangeReplacement = {
    removed: new Set(),
    placed: [],
    openEnd,
  };
  const byId = new Map(readings.map((row) => [row.id, row]));
  for (const operation of operations) {
    if (operation.type === 'delete') {
      result.removed.add(rowId(operation.readingId));
    } else if (operation.type === 'create') {
      const ms = operation.dateTime.getTime();
      // Le début de la plage de couverture : les lignes envoyées le remplacent.
      if (operation.role === 'state' && ms === fromMs) continue;
      result.placed.push({ ms, name: operation.name, description: null });
    } else {
      const id = rowId(operation.readingId);
      const row = byId.get(id) as SnapshotReading;
      const ms = operation.dateTime?.getTime() ?? msOf(row);
      const name = operation.name ?? row.name ?? '';
      if (ms === fromMs) result.removed.add(id);
      else result.placed.push({ id, ms, name, description: row.description });
    }
  }
  // Rien d'autre de cette catégorie ne reste dans la période : fins orphelines,
  // ou relevé qui avait déjà le nom de la plage de couverture.
  const names = new Set((category.children ?? []).map(({ name }) => name));
  const placed = new Set(result.placed.map(({ id }) => id));
  for (const row of readings) {
    const ms = msOf(row);
    if (
      isData(row) &&
      names.has(row.name ?? '') &&
      ms >= fromMs &&
      ms < toMs &&
      !placed.has(row.id)
    ) {
      result.removed.add(row.id);
    }
  }
  result.placed.unshift(
    ...rows.map((row) => ({ ...row, sent: true })).sort((a, b) => a.ms - b.ms),
  );
  return result;
}
