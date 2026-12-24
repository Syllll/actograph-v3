/**
 * Intervalles où un relevé peut être posé : les séances, pauses exclues.
 */
import { ReadingTypeEnum } from '../enums';
import type { IReading } from '../types';
import { getReadingTimeMs, sortReadingsByTime } from '../utils/reading-order';
import type { AdjustModel } from './types';

type AdjustSpan = AdjustModel['spans'][number];
type Placement = Pick<AdjustModel, 'spans' | 'ranges'>;

/**
 * Un intervalle va de Début, ou d'une reprise, à la pause suivante ou à Fin.
 * Une pause sans reprise dure jusqu'à la fin de la séance. Une pause de durée
 * nulle ne coupe rien. Un relevé posé avant tout Début n'est dans aucun intervalle.
 */
export function buildSpans(readings: readonly IReading[]): AdjustSpan[] {
  const spans: AdjustSpan[] = [];
  let inSession = false;
  let running: AdjustSpan | null = null;
  for (const reading of sortReadingsByTime(readings)) {
    const ms = getReadingTimeMs(reading);
    if (reading.type === ReadingTypeEnum.START) {
      inSession = true;
      if (!running) spans.push((running = { startMs: ms, endMs: null }));
    } else if (reading.type === ReadingTypeEnum.STOP) {
      if (running) running.endMs = ms;
      running = null;
      inSession = false;
    } else if (reading.type === ReadingTypeEnum.PAUSE_START) {
      if (running) running.endMs = ms;
      running = null;
    } else if (reading.type === ReadingTypeEnum.PAUSE_END && inSession && !running) {
      const last = spans[spans.length - 1];
      if (last.endMs === ms) {
        last.endMs = null;
        running = last;
      } else {
        spans.push((running = { startMs: ms, endMs: null }));
      }
    }
  }
  return spans;
}

function isStopInstant(ranges: AdjustModel['ranges'], ms: number | null): boolean {
  return ms !== null && ranges.stops.some((stop) => stop.at.getTime() === ms);
}

/**
 * Bornes incluses d'un relevé dans l'intervalle qui le contient, `null` s'il est
 * hors séance ou dans une pause. Un état ne commence pas à l'instant de Fin : il
 * n'aurait aucune durée et ne serait plus terminé par cette Fin. Entre deux
 * séances qui se touchent, une fin appartient à la première, le reste à la seconde.
 */
export function spanBounds(
  { spans, ranges }: Placement,
  ms: number,
  role: 'change' | 'end' | 'event',
): { minMs: number; maxMs: number } | null {
  const containing = spans.filter((span) => span.startMs <= ms && (span.endMs === null || ms <= span.endMs));
  const span = role === 'end' ? containing[0] : containing[containing.length - 1];
  if (!span) return null;
  const endMs = span.endMs ?? Number.POSITIVE_INFINITY;
  return {
    minMs: span.startMs,
    maxMs: role === 'change' && isStopInstant(ranges, span.endMs) ? endMs - 1 : endMs,
  };
}

function isInPause({ spans, ranges }: Placement, ms: number): boolean {
  const before = spans.filter((span) => span.startMs <= ms);
  const last = before[before.length - 1];
  if (!last || last.endMs === null || ms <= last.endMs || isStopInstant(ranges, last.endMs)) return false;
  const { endMs } = last;
  const stop = ranges.stops.find((candidate) => candidate.at.getTime() >= endMs);
  return !stop || ms < stop.at.getTime();
}

/** Raison pour laquelle un relevé ne peut pas être posé à cet instant, `null` s'il le peut. */
export function placementRefusal(
  placement: Placement,
  ms: number,
  role: 'change' | 'end' | 'event',
): 'in-pause' | 'out-of-bounds' | null {
  if (!Number.isFinite(new Date(ms).getTime())) return 'out-of-bounds';
  const bounds = spanBounds(placement, ms, role);
  if (bounds) return ms <= bounds.maxMs ? null : 'out-of-bounds';
  return isInPause(placement, ms) ? 'in-pause' : 'out-of-bounds';
}
