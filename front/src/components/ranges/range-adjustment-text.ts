/**
 * Phrases d'un ajustement de plages (`RangeAdjustment`) : une par plage
 * touchée, pour le panneau ancré. Pur : les libellés passent par `t`.
 *
 * Une plage qui s'arrête au début de la suivante (`endKind` `next`) est dite
 * finir la veille en dates seules : c'est le dernier jour qu'elle couvre.
 */
import type { RangeAdjustment, RangeEdit, StateRange } from '@actograph/core';
import {
  formatRangeTime,
  type RangeTimeOptions,
} from 'src/pages/userspace/observation/_components/readings-side/range-time-text';

type Translate = (key: string, values?: Record<string, unknown>) => string;

const sameTime = (a: Date | null, b: Date | null) =>
  (a === null && b === null) || (!!a && !!b && a.getTime() === b.getTime());

export function describeRangeAdjustment(
  adjustment: RangeAdjustment,
  edit: Pick<RangeEdit, 'observableName' | 'start'> | null,
  options: RangeTimeOptions,
  t: Translate,
): string[] {
  const day = (date: Date) => formatRangeTime(date, options);
  /** Dernier instant affiché d'une plage : la veille du suivant en dates seules. */
  const shownEnd = (range: StateRange): Date | null => {
    if (!range.end) return null;
    if (options.kind === 'date' && range.endKind !== 'explicit') return new Date(range.end.getTime() - 86_400_000);
    return range.end;
  };
  const period = (range: StateRange) => {
    const end = shownEnd(range);
    return end
      ? t('rangesUi.period', { start: day(range.start), end: day(end) })
      : t('rangesUi.periodOpen', { start: day(range.start) });
  };
  const isEdited = (range: StateRange) => !!edit && range.observableName === edit.observableName
    && range.start.getTime() === edit.start.getTime();

  const used = new Set<StateRange>();
  const sentences: string[] = [];
  for (const before of adjustment.before) {
    const pieces = adjustment.after.filter((after) => !used.has(after) && !isEdited(after)
      && (after.id === before.id || (after.id.startsWith('new:') && after.observableName === before.observableName
        && after.start.getTime() >= before.start.getTime()
        && (!before.end || after.start.getTime() < before.end.getTime()))));
    pieces.forEach((piece) => used.add(piece));
    const name = before.observableName;
    if (pieces.length === 0) {
      sentences.push(t('rangePanel.adjustRemoved', { name, period: period(before) }));
      continue;
    }
    if (pieces.length > 1) {
      sentences.push(t('rangePanel.adjustSplit', { name, first: period(pieces[0]), second: period(pieces[1]) }));
      continue;
    }
    const after = pieces[0];
    const startChanged = after.start.getTime() !== before.start.getTime();
    const endChanged = !sameTime(shownEnd(after), shownEnd(before));
    if (startChanged && endChanged) {
      sentences.push(t('rangePanel.adjustMoved', { name, period: period(after), previous: period(before) }));
    } else if (startChanged) {
      sentences.push(t('rangePanel.adjustStart', { name, date: day(after.start), previous: day(before.start) }));
    } else if (endChanged) {
      const end = shownEnd(after);
      const previous = shownEnd(before);
      if (!end) sentences.push(t('rangePanel.adjustOpen', { name }));
      else if (!previous) sentences.push(t('rangePanel.adjustEndWasOpen', { name, date: day(end) }));
      else sentences.push(t('rangePanel.adjustEnd', { name, date: day(end), previous: day(previous) }));
    }
  }
  return sentences;
}
