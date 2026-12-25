/** Séances dont les bornes trahissent sans doute une date mal écrite. */
import {
  arePausesCountedInStatistics,
  ReadingTypeEnum,
  type ChronicleTypeId,
} from '@actograph/core';
import { Clock, formatDuration, formatTime } from '../read/times';
import { count } from './confirmations';
import { DAY } from './limits';

interface Bounds {
  startMs: number;
  endMs: number;
}

const CHECK =
  'If this is not intended, a year, a month or a day is probably wrong: check the dates sent, then undo and send the call again corrected.';

/**
 * Une année fausse sur une ligne étire la séance sans rien exclure : tous les
 * autres contrôles passent. On le dit quand la séance s'allonge de plus d'un
 * jour, ou, pour une séance neuve, quand un seul vide de plus d'un jour en
 * occupe plus de la moitié. Un parcours de vie dure des années : jamais.
 *
 * `instants` : ceux de tous les relevés, bornes comprises.
 */
export function reviewSpan(
  type: ChronicleTypeId,
  clock: Clock,
  before: Bounds | null,
  after: Bounds | null,
  instants: readonly number[],
): string[] {
  if (type === 'parcours' || !after) return [];
  const total = after.endMs - after.startMs;
  if (before) {
    const old = before.endMs - before.startMs;
    if (total - old <= DAY) return [];
    const moved = [
      ...(after.startMs < before.startMs
        ? [
            `its start went from ${formatTime(
              before.startMs,
              clock,
            )} back to ${formatTime(after.startMs, clock)}`,
          ]
        : []),
      ...(after.endMs > before.endMs
        ? [
            `its end went from ${formatTime(
              before.endMs,
              clock,
            )} to ${formatTime(after.endMs, clock)}`,
          ]
        : []),
    ];
    return [
      `The session now lasts ${formatDuration(
        total,
      )}, instead of ${formatDuration(old)}: ${moved.join(', and ')}. ${CHECK}`,
    ];
  }
  const sorted = instants
    .filter((ms) => ms >= after.startMs && ms <= after.endMs)
    .sort((a, b) => a - b);
  let gap = 0;
  let from = 0;
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index] - sorted[index - 1] <= gap) continue;
    gap = sorted[index] - sorted[index - 1];
    from = sorted[index - 1];
  }
  if (gap <= DAY || gap * 2 <= total) return [];
  return [
    `Nothing is noted from ${formatTime(from, clock)} to ${formatTime(
      from + gap,
      clock,
    )}, which is ${Math.floor((gap / total) * 100)} % of the session. ${CHECK}`,
  ];
}

/** Relevés de cet appel placés dans une pause que les statistiques retirent. */
export function reviewPauses(
  meta: unknown,
  rows: readonly { type: string; name: string | null; sent: boolean }[],
): string[] {
  if (arePausesCountedInStatistics(meta)) return [];
  let paused = false;
  let inside = 0;
  for (const { type, name, sent } of rows) {
    if (type === ReadingTypeEnum.PAUSE_START) paused = true;
    else if (type !== ReadingTypeEnum.DATA) paused = false;
    else if (paused && sent && !name?.startsWith('#')) inside += 1;
  }
  return inside
    ? [
        `${count(
          inside,
          'reading of this call is',
          'readings of this call are',
        )} inside a pause. This chronicle leaves pauses out of its statistics: a state noted there has no duration before the end of the pause. Check the times.`,
      ]
    : [];
}
