import { ReadingTypeEnum } from '@actograph/core';
import type { SnapshotReading } from '../../contracts/snapshot';
import type { OutsideReason } from './chronicle-view';
import { comparePositions, Position, positionOf } from './readings-store';

/**
 * Dit si un relevé est hors séance à partir des seuls Débuts et Fins, pour une
 * page dont on ne lit pas le reste de la chronique. Même règle que `outside`
 * dans `toView`, qui vient de `getGraphDisplayScope` ; un essai les compare.
 */
export class SessionScope {
  private readonly startMs: number;
  /** Débuts et Fins de la période affichée, dans l'ordre. */
  private readonly marks: Array<Position & { stop: boolean }>;

  /** `markers` : tous les Débuts et toutes les Fins, dans l'ordre. */
  constructor(markers: readonly SnapshotReading[]) {
    const all = markers.map((marker) => ({
      ...positionOf(marker),
      stop: marker.type === ReadingTypeEnum.STOP,
    }));
    this.startMs = all.find(({ stop }) => !stop)?.ms ?? -Infinity;
    this.marks = all.filter(({ ms }) => ms >= this.startMs);
  }

  outside(reading: SnapshotReading): OutsideReason | undefined {
    const position = positionOf(reading);
    if (position.ms < this.startMs) return 'before_start';
    let low = 0;
    let high = this.marks.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (comparePositions(this.marks[middle], position) <= 0) low = middle + 1;
      else high = middle;
    }
    const previous = this.marks[low - 1];
    if (!previous?.stop || previous.id === position.id) return undefined;
    return low === this.marks.length ? 'after_end' : 'between_sessions';
  }
}
