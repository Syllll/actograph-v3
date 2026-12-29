/**
 * Réglages du menu « Affichage » du graphe. Là où l'application ramène une
 * valeur impossible à la plus proche, l'IA reçoit un refus.
 */
import {
  DEFAULT_GRAPH_AXIS_UNIT,
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  DEFAULT_GRAPH_FRIEZE_LABELS,
  GraphAxisUnit,
  GraphFriezeLabelMode,
  MAX_GRAPH_FRIEZE_HEIGHT,
  MIN_GRAPH_FRIEZE_HEIGHT,
  normalizeGraphAxisOrigin,
  normalizeObservationGraphOptions,
  OBSERVATION_META_KEYS,
  serializeGraphTimeRange,
} from '@actograph/core';
import { DATE_ONLY } from '../read/graph-settings';
import { quote } from '../read/names';
import {
  Clock,
  formatTime,
  parsePeriodBound,
  startOfDay,
  withOffset,
} from '../read/times';
import type { InstantReader } from './instants';
import type { Problems } from './problems';

export interface GraphInput {
  friezeHeight?: number;
  friezeLabels?: GraphFriezeLabelMode;
  axisUnit?: GraphAxisUnit;
  /** Null : l'axe commence au premier relevé. */
  axisOrigin?: string | null;
  /** Null : tout montrer. */
  period?: { from: string; to: string } | null;
}

export interface GraphEditing {
  /** `meta` telle qu'elle sera sans ces réglages. */
  meta: Record<string, unknown>;
  bounds: { startMs: number; endMs: number } | null;
  clock: Clock;
  /** Null : le fuseau manque, ce défaut est déjà noté. */
  read: InstantReader | null;
  problems: Problems;
  warnings: string[];
}

/** Vrai si une heure envoyée ne se lit qu'avec le fuseau de la chronique. */
export const graphUsesTimes = ({ axisOrigin, period }: GraphInput): boolean =>
  !!period || (!!axisOrigin && !DATE_ONLY.test(axisOrigin.trim()));

/** Clés de `meta` à écrire (`null` : à retirer) et noms de ce qui change. */
export function editGraphSettings(
  input: GraphInput,
  editing: GraphEditing,
): { meta: Record<string, unknown>; changed: string[] } {
  const { clock, problems } = editing;
  const { friezeHeight, friezeLabels, axisUnit, axisOrigin, period } = input;
  const current = normalizeObservationGraphOptions(editing.meta);
  const meta: Record<string, unknown> = {};
  const changed: string[] = [];
  const put = (
    key: keyof typeof OBSERVATION_META_KEYS & keyof typeof current,
    name: string,
    value: unknown,
    byDefault: unknown = null,
  ) => {
    if (value === undefined || value === current[key]) return;
    // Un réglage par défaut s'écrit en retirant la clé.
    meta[OBSERVATION_META_KEYS[key]] = value === byDefault ? null : value;
    changed.push(name);
  };
  const refuse = (field: string, code: string, message: string) => {
    problems.add({
      field: `graph.${field}`,
      code,
      message: `graph.${field}: ${message}`,
    });
    return undefined;
  };

  if (
    friezeHeight !== undefined &&
    (friezeHeight < MIN_GRAPH_FRIEZE_HEIGHT ||
      friezeHeight > MAX_GRAPH_FRIEZE_HEIGHT)
  ) {
    refuse(
      'friezeHeight',
      'INVALID_VALUE',
      `send ${MIN_GRAPH_FRIEZE_HEIGHT} to ${MAX_GRAPH_FRIEZE_HEIGHT} pixels, not ${friezeHeight}.`,
    );
  } else {
    put(
      'graphFriezeHeight',
      'frieze height',
      friezeHeight,
      DEFAULT_GRAPH_FRIEZE_HEIGHT,
    );
  }
  put(
    'graphFriezeLabels',
    'frieze labels',
    friezeLabels,
    DEFAULT_GRAPH_FRIEZE_LABELS,
  );

  const elapsed = clock.mode === 'chronometer';
  const NO_DATES =
    'this chronicle uses elapsed times, and this setting only exists for dates.';
  if (elapsed && axisUnit && axisUnit !== DEFAULT_GRAPH_AXIS_UNIT) {
    refuse('axisUnit', 'NO_DATES', NO_DATES);
  } else {
    put('graphAxisUnit', 'axis unit', axisUnit, DEFAULT_GRAPH_AXIS_UNIT);
  }
  if (elapsed && axisOrigin) {
    refuse('axisOrigin', 'NO_DATES', NO_DATES);
  } else if (axisOrigin !== undefined) {
    put(
      'graphAxisOrigin',
      'axis origin',
      axisOrigin === null ? null : readOrigin(axisOrigin, editing, refuse),
    );
  }

  if (period === null) {
    put('graphTimeRange', 'visible period', null);
  } else if (period) {
    const range = readPeriod(period, editing, refuse);
    const { graphTimeRange: old } = current;
    if (
      range &&
      (old?.start.getTime() !== range.start || old?.end.getTime() !== range.end)
    ) {
      put('graphTimeRange', 'visible period', serializeGraphTimeRange(range));
    }
  }
  return { meta, changed };
}

type Refuse = (field: string, code: string, message: string) => undefined;

function readOrigin(
  sent: string,
  { clock, read, bounds, problems, warnings }: GraphEditing,
  refuse: Refuse,
): string | undefined {
  if (clock.mode === 'chronometer') return undefined;
  const text = sent.trim();
  let origin: string;
  let ms: number | undefined;
  if (DATE_ONLY.test(text)) {
    if (!normalizeGraphAxisOrigin(text)) {
      return refuse(
        'axisOrigin',
        'INVALID_TIME',
        `${quote(text)} is not a date that exists.`,
      );
    }
    origin = text;
    ms = startOfDay(text, clock.timeZone).getTime();
  } else {
    const field = 'graph.axisOrigin';
    ms = read ? problems.try(field, () => read(text, field)) : undefined;
    if (ms === undefined) return undefined;
    // Avec son décalage : l'application montre le jour écrit dans ce texte.
    origin = withOffset(new Date(ms), clock.timeZone);
  }
  if (bounds && ms > bounds.startMs) {
    warnings.push(
      `"axisOrigin" has no effect: it is after the start of the session, ${formatTime(
        bounds.startMs,
        clock,
      )}, where the axis starts anyway.`,
    );
  }
  return origin;
}

/** Mêmes règles que `from` et `to` dans `render_graph`. */
function readPeriod(
  period: { from: string; to: string },
  { clock, read, bounds, problems, warnings }: GraphEditing,
  refuse: Refuse,
): { start: number; end: number } | undefined {
  if (!read) return undefined;
  const bound = (side: 'from' | 'to') => {
    const field = `graph.period.${side}`;
    const text = period[side];
    return problems.try(field, () =>
      clock.mode === 'calendar' && DATE_ONLY.test(text.trim())
        ? parsePeriodBound(text, clock, side, field).getTime()
        : read(text, field),
    );
  };
  const [start, end] = [bound('from'), bound('to')];
  if (start === undefined || end === undefined) return undefined;
  if (start >= end) {
    return refuse('period', 'INVALID_PERIOD', '"from" must be before "to".');
  }
  if (bounds) {
    const session = `${formatTime(bounds.startMs, clock)} to ${formatTime(
      bounds.endMs,
      clock,
    )}`;
    if (start >= bounds.endMs || end <= bounds.startMs) {
      return refuse(
        'period',
        'PERIOD_OUTSIDE_SESSION',
        `it does not overlap the session, which runs from ${session}.`,
      );
    }
    if (start <= bounds.startMs && end >= bounds.endMs) {
      warnings.push(
        `"period" covers the whole session (${session}), so the graph hides nothing. To remove the saved period, send null.`,
      );
    }
  }
  return { start, end };
}
