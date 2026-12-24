import {
  formatCalendarDateTime,
  getLocalTimeZone,
  parseCalendarDateTimeInTimeZone,
} from '@actograph/core';
import { CHRONOMETER_T0 } from './chronometer.constants';
import { formatSegmentedDuration, parseSegmentedDuration } from './segmented-time';

/**
 * Logique pure de la réglette de plage de temps visible (TimeRangeSlider).
 * Les positions de la réglette sont normalisées sur [0, SLIDER_RESOLUTION]
 * pour un pas clavier utile quelle que soit la durée de la chronique.
 *
 * La piste couvre d'abord toute la chronique. Quand la plage choisie n'en
 * occupe plus qu'une petite partie, la piste se resserre autour d'elle
 * (`nextTrackWindow`) : un même geste descend alors des siècles aux jours.
 */

export const TIME_RANGE_SLIDER_RESOLUTION = 1000;

export interface TimeBoundsMs {
  startMs: number;
  endMs: number;
}

export interface SliderPositions {
  min: number;
  max: number;
}

export type TimeRangeFieldMode = 'calendar' | 'chronometer';

export interface TimeRangeFieldOptions {
  mode: TimeRangeFieldMode;
  timeZone?: string;
  /** Saisie et affichage en dates seules (format d'affichage « date »). */
  dateOnly?: boolean;
  /** Bornes affichées à la milliseconde (plage courte : voir `needsMillisecondBoundaries`). */
  milliseconds?: boolean;
}

/** Sous cette durée de plage, deux bornes à la seconde ne se distinguent plus assez. */
const MILLISECOND_BOUNDARIES_BELOW_MS = 60 * 1000;

/**
 * Vrai quand les bornes d'une plage doivent s'afficher à la milliseconde :
 * plage de moins d'une minute, pour que « Du » et « Au » restent distincts et
 * exacts quand on zoome jusqu'aux millisecondes.
 */
export function needsMillisecondBoundaries(range: TimeBoundsMs | null | undefined): boolean {
  return hasWidth(range) && range.endMs - range.startMs < MILLISECOND_BOUNDARIES_BELOW_MS;
}

function hasWidth(bounds: TimeBoundsMs | null | undefined): bounds is TimeBoundsMs {
  return !!bounds && Number.isFinite(bounds.startMs) && Number.isFinite(bounds.endMs)
    && bounds.endMs > bounds.startMs;
}

/**
 * Borne une plage dans les données. `null` (toute la chronique) si la plage
 * est absente, vide, inversée, hors données ou couvre déjà toutes les données.
 */
export function clampVisibleRange(
  range: TimeBoundsMs | null | undefined,
  data: TimeBoundsMs | null | undefined,
): TimeBoundsMs | null {
  if (!range || !hasWidth(data)) return null;
  if (!Number.isFinite(range.startMs) || !Number.isFinite(range.endMs)) return null;
  if (!(range.endMs > range.startMs)) return null;
  const startMs = Math.max(data.startMs, range.startMs);
  const endMs = Math.min(data.endMs, range.endMs);
  if (!(endMs > startMs)) return null;
  if (startMs === data.startMs && endMs === data.endMs) return null;
  return { startMs, endMs };
}

export function rangeToSliderPositions(
  range: TimeBoundsMs | null | undefined,
  data: TimeBoundsMs | null | undefined,
  /** Portion de la chronique couverte par la piste ; absente = toute la chronique. */
  track?: TimeBoundsMs | null,
): SliderPositions {
  const full = { min: 0, max: TIME_RANGE_SLIDER_RESOLUTION };
  const clamped = clampVisibleRange(range, data);
  if (!clamped || !hasWidth(data)) return full;
  const shown = hasWidth(track) ? track : data;
  const span = shown.endMs - shown.startMs;
  const toPosition = (ms: number) => Math.max(0, Math.min(TIME_RANGE_SLIDER_RESOLUTION,
    ((ms - shown.startMs) / span) * TIME_RANGE_SLIDER_RESOLUTION));
  return { min: toPosition(clamped.startMs), max: toPosition(clamped.endMs) };
}

/**
 * Convertit des positions de réglette en plage. Les poignées confondues sont
 * écartées d'un pas (une plage de largeur nulle est refusée).
 */
export function sliderPositionsToRange(
  positions: SliderPositions,
  data: TimeBoundsMs | null | undefined,
  track?: TimeBoundsMs | null,
): TimeBoundsMs | null {
  if (!hasWidth(data)) return null;
  const shown = hasWidth(track) ? track : data;
  const clampPosition = (value: number) =>
    Math.max(0, Math.min(TIME_RANGE_SLIDER_RESOLUTION, Number.isFinite(value) ? value : 0));
  let min = clampPosition(Math.min(positions.min, positions.max));
  let max = clampPosition(Math.max(positions.min, positions.max));
  if (max - min < 1) {
    if (max + 1 <= TIME_RANGE_SLIDER_RESOLUTION) max = min + 1;
    else min = max - 1;
  }
  const span = shown.endMs - shown.startMs;
  const toMs = (position: number) =>
    Math.round(shown.startMs + (position / TIME_RANGE_SLIDER_RESOLUTION) * span);
  const startMs = toMs(min);
  // Piste de quelques millisecondes : une plage dure au moins une milliseconde.
  const endMs = Math.max(toMs(max), startMs + 1);
  return clampVisibleRange({ startMs, endMs }, data);
}

/** Sous cette part de la piste, la plage est trop étroite pour être réglée au pixel. */
const TRACK_MIN_RANGE_RATIO = 0.1;
/** Après resserrement ou élargissement, la plage occupe un tiers de la piste. */
const TRACK_SPAN_FACTOR = 3;

/**
 * Portion de la chronique que la piste doit couvrir pour régler `range`, ou
 * `null` pour toute la chronique. À appeler hors glissement : la piste ne
 * bouge jamais sous la souris. Elle se resserre quand la plage en occupe moins
 * d'un dixième, s'élargit quand une poignée est poussée contre un bord qui
 * n'est pas celui de la chronique, et ne change pas sinon.
 */
export function nextTrackWindow(
  current: TimeBoundsMs | null,
  range: TimeBoundsMs | null | undefined,
  data: TimeBoundsMs | null | undefined,
  minSpanMs: number,
): TimeBoundsMs | null {
  const shown = clampVisibleRange(range, data);
  if (!shown || !hasWidth(data)) return null;
  const track = clampVisibleRange(current, data) ?? data;
  const trackSpan = track.endMs - track.startMs;
  const span = shown.endMs - shown.startMs;
  const contained = shown.startMs >= track.startMs && shown.endMs <= track.endMs;
  const againstEdge = (shown.startMs <= track.startMs && track.startMs > data.startMs)
    || (shown.endMs >= track.endMs && track.endMs < data.endMs);
  const tooNarrow = span < trackSpan * TRACK_MIN_RANGE_RATIO && trackSpan > minSpanMs;
  if (contained && !againstEdge && !tooNarrow) return track === data ? null : track;

  const nextSpan = Math.min(data.endMs - data.startMs, Math.max(span * TRACK_SPAN_FACTOR, minSpanMs));
  const centeredStart = (shown.startMs + shown.endMs - nextSpan) / 2;
  const startMs = Math.round(Math.max(data.startMs, Math.min(data.endMs - nextSpan, centeredStart)));
  return clampVisibleRange({ startMs, endMs: Math.round(startMs + nextSpan) }, data);
}

/** Facteur d'un cran en arrière (bouton « Élargir ») : le même que celui de la piste. */
const WIDEN_FACTOR = TRACK_SPAN_FACTOR;

/**
 * Plage élargie d'un cran autour de son centre, bornée à la chronique.
 * `null` (toute la chronique) quand elle la couvre, ou sans plage active.
 */
export function widenVisibleRange(
  range: TimeBoundsMs | null | undefined,
  data: TimeBoundsMs | null | undefined,
): TimeBoundsMs | null {
  const shown = clampVisibleRange(range, data);
  if (!shown || !hasWidth(data)) return null;
  const span = Math.min(data.endMs - data.startMs, (shown.endMs - shown.startMs) * WIDEN_FACTOR);
  const centeredStart = (shown.startMs + shown.endMs - span) / 2;
  const startMs = Math.round(Math.max(data.startMs, Math.min(data.endMs - span, centeredStart)));
  return clampVisibleRange({ startMs, endMs: Math.round(startMs + span) }, data);
}

/** Plage la plus courte que « Agrandir ici » demande. */
const ZOOM_MIN_SPAN_MS = 10;

/**
 * Plage de largeur `spanMs` autour d'un instant, ramenée dans la chronique.
 * `null` si elle ne resserre pas `shown` : il n'y a plus rien à agrandir.
 */
export function zoomedVisibleRange(
  shown: TimeBoundsMs | null | undefined,
  data: TimeBoundsMs | null | undefined,
  atMs: number,
  spanMs: number,
): TimeBoundsMs | null {
  if (!hasWidth(data) || !Number.isFinite(atMs)) return null;
  const current = clampVisibleRange(shown, data) ?? data;
  const span = Math.round(Math.max(spanMs, ZOOM_MIN_SPAN_MS));
  if (!(span < current.endMs - current.startMs)) return null;
  const startMs = Math.round(Math.max(data.startMs, Math.min(data.endMs - span, atMs - span / 2)));
  return clampVisibleRange({ startMs, endMs: startMs + span }, data);
}

const CALENDAR_DATE_ONLY_FORMAT = 'DD/MM/YYYY';
const CALENDAR_FORMAT = 'DD/MM/YYYY HH:mm:ss';
const CALENDAR_MS_FORMAT = 'DD/MM/YYYY HH:mm:ss.SSS';

/** Texte d'un champ « Du » / « Au ». */
export function formatRangeBoundary(ms: number, options: TimeRangeFieldOptions): string {
  if (!Number.isFinite(ms)) return '';
  if (options.mode === 'chronometer') {
    return formatSegmentedDuration(ms - CHRONOMETER_T0.getTime());
  }
  return formatCalendarDateTime(
    new Date(ms),
    options.timeZone,
    options.dateOnly
      ? CALENDAR_DATE_ONLY_FORMAT
      : options.milliseconds ? CALENDAR_MS_FORMAT : CALENDAR_FORMAT,
  );
}

/** Format attendu (clé i18n `graphUi.timeRange.placeholder.*`). */
export function rangeBoundaryPlaceholderKey(
  options: TimeRangeFieldOptions,
): 'duration' | 'date' | 'dateTime' | 'dateTimeMs' {
  if (options.mode === 'chronometer') return 'duration';
  if (options.dateOnly) return 'date';
  return options.milliseconds ? 'dateTimeMs' : 'dateTime';
}

/**
 * Saisies abrégées d'une date : `1789` (l'année), `07/1789` ou `071789` (le
 * mois), `14/7/1789` (jour ou mois sur un chiffre) et `14071789` (chiffres
 * seuls) deviennent `JJ/MM/AAAA`. Pour
 * « Du », le premier jour de l'année ou du mois ; pour « Au », le dernier.
 */
function normalizeCalendarEntry(text: string, edge: 'start' | 'end'): string {
  const pad = (value: string | number) => String(value).padStart(2, '0');
  // Chiffres seuls, comme dans les champs à masque : `01012010`, `032014`.
  const compactDate = /^(\d{2})(\d{2})(\d{4})$/.exec(text);
  if (compactDate) return `${compactDate[1]}/${compactDate[2]}/${compactDate[3]}`;
  const compactMonth = /^(\d{2})(\d{4})$/.exec(text);
  if (compactMonth) return normalizeCalendarEntry(`${compactMonth[1]}/${compactMonth[2]}`, edge);
  const year = /^(\d{4})$/.exec(text);
  if (year) return edge === 'start' ? `01/01/${year[1]}` : `31/12/${year[1]}`;
  const month = /^(\d{1,2})\/(\d{4})$/.exec(text);
  if (month) {
    const monthNumber = Number(month[1]);
    const yearNumber = Number(month[2]);
    if (monthNumber < 1 || monthNumber > 12) return text;
    // Jour 0 du mois suivant : dernier jour du mois (setUTCFullYear accepte les années sous 100).
    const lastDay = new Date(Date.UTC(2000, monthNumber, 0));
    lastDay.setUTCFullYear(yearNumber, monthNumber, 0);
    return `${edge === 'start' ? '01' : pad(lastDay.getUTCDate())}/${pad(monthNumber)}/${month[2]}`;
  }
  const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(.*)$/.exec(text);
  if (date) return `${pad(date[1]!)}/${pad(date[2]!)}/${date[3]}${date[4]}`;
  return text;
}

/**
 * Lit un champ « Du » / « Au ». En calendrier, une date sans heure vaut le
 * début du jour pour « Du » et la fin du jour pour « Au » ; une année ou un
 * mois seuls valent leur premier ou leur dernier jour.
 * @returns l'instant en ms, ou null si la saisie est invalide
 */
export function parseRangeBoundary(
  text: string,
  edge: 'start' | 'end',
  options: TimeRangeFieldOptions,
): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (options.mode === 'chronometer') {
    const duration = parseSegmentedDuration(trimmed);
    return duration === null ? null : CHRONOMETER_T0.getTime() + duration;
  }
  const timeZone = options.timeZone || getLocalTimeZone();
  const normalized = normalizeCalendarEntry(trimmed, edge);
  const dateOnly = /^\d{2}\/\d{2}\/\d{4}$/.test(normalized);
  const wallText = dateOnly && edge === 'end' ? `${normalized} 23:59:59.999` : normalized;
  const parsed = parseCalendarDateTimeInTimeZone(wallText, timeZone, 'earlier');
  return parsed ? parsed.getTime() : null;
}

/** Erreur d'un champ « Du » ou « Au » : format illisible, hors de la chronique, ou bornes inversées. */
export type RangeBoundaryError = 'format' | 'outside' | 'order';

/**
 * Valide la saisie d'une borne de la réglette. Renvoie la plage demandée
 * (avant bornage aux données) ou la nature de l'erreur.
 */
export function validateRangeBoundary(
  text: string,
  edge: 'start' | 'end',
  shown: TimeBoundsMs,
  data: TimeBoundsMs,
  options: TimeRangeFieldOptions,
): { range: TimeBoundsMs } | { error: RangeBoundaryError } {
  const ms = parseRangeBoundary(text, edge, options);
  if (ms === null) return { error: 'format' };
  if (edge === 'start' ? ms >= data.endMs : ms <= data.startMs) return { error: 'outside' };
  const range = edge === 'start'
    ? { startMs: ms, endMs: shown.endMs }
    : { startMs: shown.startMs, endMs: ms };
  if (!(range.endMs > range.startMs)) return { error: 'order' };
  return { range };
}

/** Largeur estimée d'une bulle de la réglette (px), sans mesurer le DOM. */
function estimatedBubbleWidth(label: string): number {
  return label.length * 7 + 16;
}

/**
 * Vrai quand les deux bulles de la réglette se chevaucheraient : leurs
 * centres sont plus proches que la moitié de leurs largeurs cumulées (plus
 * une marge). Elles sont alors fusionnées en une seule bulle « début – fin ».
 */
export function shouldMergeRangeBubbles(options: {
  positions: SliderPositions;
  trackWidthPx: number;
  startLabel: string;
  endLabel: string;
}): boolean {
  const { positions, trackWidthPx, startLabel, endLabel } = options;
  if (!(trackWidthPx > 0)) return false;
  const distancePx = ((positions.max - positions.min) / TIME_RANGE_SLIDER_RESOLUTION) * trackWidthPx;
  return distancePx < (estimatedBubbleWidth(startLabel) + estimatedBubbleWidth(endLabel)) / 2 + 8;
}

/** Texte de la bulle fusionnée. */
export function mergedRangeBubbleLabel(startLabel: string, endLabel: string): string {
  return startLabel === endLabel ? startLabel : `${startLabel} – ${endLabel}`;
}
