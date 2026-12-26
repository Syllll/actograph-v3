import {
  arePausesCountedInStatistics,
  areSessionGapsCountedInStatistics,
  calculateCategoryStatistics,
  calculateCategoryStatisticsForPeriods,
  calculateConditionalStatistics,
  calculateGeneralStatistics,
  ConditionOperatorEnum,
  diagnoseProtocolCorrespondence,
  hasMissingStopReading,
  ObservableStateEnum,
  ReadingTypeEnum,
  type ICategoryStatistics,
} from '@actograph/core';
import { McpToolError } from '../../contracts/errors';
import {
  assertProtocolReadable,
  CategoryView,
  ChronicleView,
  isComment,
} from './chronicle-view';
import { foldName, matchName, quote, resolveName } from './names';
import { formatDuration, formatTime, parsePeriodBound } from './times';

/**
 * Statistiques, calculées par les mêmes fonctions de @actograph/core que
 * `StatisticsService` et sur les mêmes relevés. Ce service n'est pas appelé :
 * il ne vérifie pas à qui appartient la chronique.
 *
 * Les fonctions de core ne refusent rien : un nom inconnu, ou un événement pris
 * pour un état, y donnent une durée plausible et fausse. Tout est donc vérifié
 * ici avant de les appeler.
 */
export interface StatisticsRequest {
  kind: 'general' | 'category' | 'conditional';
  categories?: string[];
  target?: string;
  conditions?: Array<{ observable: string; state?: 'on' | 'off' }>;
  operator?: 'and' | 'or';
  from?: string;
  to?: string;
  pauses?: 'counted' | 'excluded';
}

export interface StatisticsRow {
  category: string;
  observable: string | null;
  kind: 'state' | 'event';
  /** `null` pour un événement, qui n'a pas de durée. */
  durationMs: number | null;
  percent: number | null;
  count: number;
  /** Observables relevés au moins une fois (vue générale). */
  observablesUsed?: number;
}

/** Données simples : elles traversent la frontière du fil de calcul. */
export interface ChronicleStatistics {
  id: string;
  categoryNames: string[];
  /** Aucun relevé du tout. */
  empty: boolean;
  rows: StatisticsRow[];
  /** Durée sur laquelle portent les pourcentages. */
  basisMs: number;
  summary: Record<string, unknown>;
  missing: Array<{ category: string; suggestions: string[] }>;
}

export function computeStatistics(
  view: ChronicleView,
  request: StatisticsRequest,
): ChronicleStatistics {
  assertProtocolReadable(view);
  const { meta } = view.chronicle;
  const includePauses = request.pauses
    ? request.pauses === 'counted'
    : arePausesCountedInStatistics(meta);
  // Réglage de la chronique, comme dans l'application.
  const includeSessionGaps = areSessionGapsCountedInStatistics(meta);
  const general = calculateGeneralStatistics(
    view.readings,
    view.items,
    includePauses,
    { categoryGroups: meta?.categoryGroups, includeSessionGaps },
  );
  const period = readPeriod(view, request);
  const selection = selectCategories(view, request.categories);

  const base = {
    id: view.id,
    categoryNames: view.categories.map(({ name }) => name),
    empty: !view.readings.length,
    missing: selection.missing,
  };
  const summary = summarize(view, general, includePauses, includeSessionGaps);
  if (request.kind === 'conditional') {
    const result = conditional(
      view,
      request,
      period,
      includePauses,
      includeSessionGaps,
    );
    return {
      ...base,
      rows: result.rows,
      basisMs: result.basisMs,
      summary: {
        ...summary,
        ...result.summary,
        // À la fin de la séance, rien ne suit : ces relevés sont comptés.
        ...(period &&
          period.endMs < period.observationEndMs &&
          atPeriodEnd(view, period)),
      },
    };
  }
  if (!view.bounds) return { ...base, rows: [], basisMs: 0, summary };

  // Une période qui couvre toute la séance se calcule comme sans période : le
  // calcul par périodes ignore un événement noté à l'instant même de la fin.
  const window = period && !period.whole ? period : null;
  const statistics = new Map(
    selection.categories.map((category) => [
      category,
      window
        ? withSessionEnd(
            view,
            window,
            calculateCategoryStatisticsForPeriods(
              // La catégorie seule : le calcul la cherche par son identifiant.
              [category.item],
              category.item.id,
              view.scoped,
              [
                {
                  start: new Date(window.startMs),
                  end: new Date(window.endMs),
                },
              ],
              includePauses,
              new Date(period?.observationEndMs ?? window.endMs),
              { includeSessionGaps },
            ),
          )
        : calculateCategoryStatistics(
            category.item,
            view.scoped,
            new Date(view.bounds?.startMs ?? 0),
            new Date(view.bounds?.endMs ?? 0),
            includePauses,
            { includeSessionGaps },
          ),
    ]),
  );
  const [first] = statistics.values();
  const basisMs =
    (window ? first?.observationDuration : general.observationDuration) ?? 0;

  const rows =
    request.kind === 'category'
      ? [...statistics].flatMap(([category, result]) =>
          observableRows(category, result),
        )
      : [...statistics].map(([category, result]) =>
          categoryRow(category, result, basisMs),
        );
  return {
    ...base,
    rows,
    basisMs,
    summary: {
      ...summary,
      ...(period && {
        period: describePeriod(view, period),
        periodDurationMs: basisMs,
        periodDuration: formatDuration(basisMs),
        // À la fin de la séance, rien ne suit : ces relevés sont comptés.
        ...(period.endMs < period.observationEndMs &&
          atPeriodEnd(view, period)),
      }),
      ...(request.kind === 'general' &&
        !request.categories &&
        !window &&
        general.groups && {
          groups: general.groups.map((group) => ({
            group: group.groupName,
            durationMs: group.coveredDuration,
            duration: formatDuration(group.coveredDuration),
            percent: roundPercent(group.coveredPercentage),
            count: group.onCount,
          })),
        }),
    },
  };
}

function summarize(
  view: ChronicleView,
  general: ReturnType<typeof calculateGeneralStatistics>,
  includePauses: boolean,
  includeSessionGaps: boolean,
): Record<string, unknown> {
  const { unknownReadingCount } = diagnoseProtocolCorrespondence(
    view.scoped,
    view.items,
  );
  const dataReadings = view.scoped.filter(
    ({ type }) => type === ReadingTypeEnum.DATA,
  ).length;
  return {
    id: view.id,
    name: view.chronicle.name,
    observationDurationMs: general.observationDuration,
    observationDuration: formatDuration(general.observationDuration),
    dataReadings,
    markers: general.totalReadings - dataReadings,
    pauseCount: general.pauseCount,
    pauseDurationMs: general.pauseDuration,
    pauses: includePauses ? 'counted' : 'excluded',
    // Seulement s'il y a du temps entre deux séances.
    ...(general.sessionGapDuration && {
      sessionGapDurationMs: general.sessionGapDuration,
      sessionGaps: includeSessionGaps ? 'counted' : 'excluded',
    }),
    // Sans relevé de fin, la dernière durée s'arrête au dernier relevé.
    provisional: hasMissingStopReading(view.readings),
    excludedOutsideSession: view.outside.size,
    unknownObservableReadings: unknownReadingCount,
  };
}

/** Catégories demandées, ou toutes. Un nom absent est signalé, pas compté zéro. */
function selectCategories(view: ChronicleView, wanted?: string[]) {
  if (!wanted) return { categories: view.categories, missing: [] };
  const names = view.categories.map(({ name }) => name);
  const kept = new Set<string>();
  const missing: ChronicleStatistics['missing'] = [];
  wanted.forEach((category, index) => {
    const match = matchName(category, names);
    if (match.kind === 'unknown') {
      missing.push({ category, suggestions: match.suggestions });
      return;
    }
    kept.add(
      resolveName(category, {
        what: 'category',
        candidates: names,
        chronicleId: view.id,
        field: `categories[${index}]`,
      }),
    );
  });
  return {
    categories: view.categories.filter(({ name }) => kept.has(name)),
    missing,
  };
}

function observableRows(
  category: CategoryView,
  result: ICategoryStatistics,
): StatisticsRow[] {
  return result.observables.map((observable) => ({
    category: category.name,
    observable: observable.observableName,
    kind: category.kind,
    durationMs: category.kind === 'state' ? observable.onDuration : null,
    percent:
      category.kind === 'state' ? roundPercent(observable.onPercentage) : null,
    count: observable.onCount,
  }));
}

function categoryRow(
  category: CategoryView,
  result: ICategoryStatistics,
  basisMs: number,
): StatisticsRow {
  const state = category.kind === 'state';
  const durationMs = result.totalCategoryDuration ?? 0;
  return {
    category: category.name,
    observable: null,
    kind: category.kind,
    durationMs: state ? durationMs : null,
    percent: state
      ? roundPercent(basisMs > 0 ? (durationMs / basisMs) * 100 : 0)
      : null,
    count: result.observables.reduce((sum, { onCount }) => sum + onCount, 0),
    observablesUsed: result.observables.filter(({ onDuration, onCount }) =>
      state ? onDuration > 0 : onCount > 0,
    ).length,
  };
}

interface Period {
  startMs: number;
  endMs: number;
  whole: boolean;
  observationEndMs: number;
}

/** Période demandée, ramenée à la séance. */
function readPeriod(
  view: ChronicleView,
  { from, to }: StatisticsRequest,
): Period | null {
  if (from === undefined && to === undefined) return null;
  const { clock, bounds } = view;
  const start =
    from === undefined ? null : parsePeriodBound(from, clock, 'from');
  const end = to === undefined ? null : parsePeriodBound(to, clock, 'to');
  if (start && end && start >= end) {
    throw new McpToolError('INVALID_PERIOD', '"from" must be before "to".', {
      field: 'from',
    });
  }
  if (!bounds) return null;
  const startMs = Math.max(bounds.startMs, start?.getTime() ?? -Infinity);
  const endMs = Math.min(bounds.endMs, end?.getTime() ?? Infinity);
  if (startMs >= endMs) {
    throw new McpToolError(
      'PERIOD_OUTSIDE_SESSION',
      `The period from/to does not overlap the session of ${
        view.id
      }, which runs from ${formatTime(bounds.startMs, clock)} to ${formatTime(
        bounds.endMs,
        clock,
      )}.`,
      { field: from === undefined ? 'to' : 'from' },
    );
  }
  return {
    startMs,
    endMs,
    whole: startMs === bounds.startMs && endMs === bounds.endMs,
    observationEndMs: bounds.endMs,
  };
}

/**
 * Core compte un relevé quand il commence dans [début, fin[, comme le mode
 * conditionnel de l'application : sans cela, deux périodes qui se suivent le
 * compteraient deux fois. Un relevé placé juste à la fin est donc signalé.
 */
function atPeriodEnd(view: ChronicleView, period: Period | null) {
  if (!period || period.whole) return {};
  const count = namesAt(view, period.endMs).length;
  return count ? { readingsExactlyAtEnd: count } : {};
}

/** Observables notés à cet instant même. */
const namesAt = (view: ChronicleView, ms: number): string[] =>
  view.scoped
    .filter(
      (reading) =>
        reading.type === ReadingTypeEnum.DATA &&
        !isComment(reading) &&
        reading.dateTime.getTime() === ms,
    )
    .map(({ name }) => name ?? '');

/** Une période qui va jusqu'à la fin de la séance compte aussi son dernier instant. */
function withSessionEnd(
  view: ChronicleView,
  { endMs, observationEndMs }: Period,
  result: ICategoryStatistics,
): ICategoryStatistics {
  if (endMs < observationEndMs) return result;
  const names = namesAt(view, endMs);
  if (!names.length) return result;
  return {
    ...result,
    observables: result.observables.map((observable) => ({
      ...observable,
      onCount:
        observable.onCount +
        names.filter((name) => name === observable.observableName).length,
    })),
  };
}

const describePeriod = (view: ChronicleView, period: Period) => ({
  from: formatTime(period.startMs, view.clock),
  to: formatTime(period.endMs, view.clock),
});

function conditional(
  view: ChronicleView,
  request: StatisticsRequest,
  period: Period | null,
  includePauses: boolean,
  includeSessionGaps: boolean,
) {
  const target = resolveTarget(view, request.target ?? '');
  const conditions = (request.conditions ?? []).map((condition, index) => ({
    observable: resolveCondition(view, condition.observable, index, target),
    state: condition.state ?? 'on',
  }));
  const states = new Map<string, string>();
  for (const { observable, state } of conditions) {
    const previous = states.get(observable);
    if (previous && previous !== state && request.operator !== 'or') {
      throw new McpToolError(
        'CONTRADICTORY_CONDITIONS',
        `${quote(
          observable,
        )} cannot be "on" and "off" at the same time. Remove one of the two conditions, or use operator "or".`,
        { field: 'conditions' },
      );
    }
    states.set(observable, state);
  }

  // Même demande que le mode avancé de l'application : un groupe, une période.
  const { categoryStatistics, filteredPeriods } =
    calculateConditionalStatistics(
      view.readings,
      view.items,
      {
        conditionGroups: [
          {
            observables: conditions.map(({ observable, state }) => ({
              observableName: observable,
              state: state as ObservableStateEnum,
            })),
            operator: (request.operator ?? 'and') as ConditionOperatorEnum,
            ...(period &&
              !period.whole && {
                timeRange: {
                  startTime: new Date(period.startMs),
                  endTime: new Date(period.endMs),
                },
              }),
          },
        ],
        groupOperator: ConditionOperatorEnum.AND,
        targetCategoryId: target.category.item.id,
      },
      includePauses,
      { includeSessionGaps },
    );
  const basisMs =
    categoryStatistics.observationDuration ??
    filteredPeriods.reduce(
      (sum, { start, end }) => sum + (end.getTime() - start.getTime()),
      0,
    );
  const rows = observableRows(target.category, categoryStatistics).filter(
    ({ observable }) =>
      target.observable === null || observable === target.observable,
  );
  return {
    rows,
    basisMs,
    summary: {
      conditions,
      operator: request.operator ?? 'and',
      ...(period && { period: describePeriod(view, period) }),
      matchingPeriods: filteredPeriods.length,
      matchingDurationMs: basisMs,
      matchingDuration: formatDuration(basisMs),
    },
  };
}

function resolveTarget(
  view: ChronicleView,
  wanted: string,
): { category: CategoryView; observable: string | null } {
  const observables = view.categories.flatMap((category) =>
    category.observables
      .filter(({ stateEnd }) => !stateEnd)
      .map(({ name }) => ({ category, name })),
  );
  const name = resolveName(wanted, {
    what: 'category or observable',
    candidates: [
      ...view.categories.map((category) => category.name),
      ...observables.map((observable) => observable.name),
    ],
    chronicleId: view.id,
    field: 'target',
  });
  const categories = view.categories.filter((entry) => entry.name === name);
  // Un nom porté à la fois par une catégorie et un observable : la catégorie,
  // dont les lignes contiennent aussi celle de l'observable.
  const found = categories.length
    ? categories.map((category) => ({ category, observable: null }))
    : observables
        .filter((entry) => entry.name === name)
        .map(({ category }) => ({ category, observable: name }));
  if (found.length > 1) throw duplicate(view, name, 'target');
  return found[0];
}

function resolveCondition(
  view: ChronicleView,
  wanted: string,
  index: number,
  target: { category: CategoryView },
): string {
  const field = `conditions[${index}].observable`;
  const all = view.categories.flatMap((category) =>
    category.observables.map((observable) => ({ category, ...observable })),
  );
  const categoryMatch = matchName(
    wanted,
    view.categories.map(({ name }) => name),
  );
  const candidates = all.map(({ name }) => name);
  if (
    categoryMatch.kind === 'found' &&
    matchName(wanted, candidates).kind === 'unknown'
  ) {
    throw new McpToolError(
      'CATEGORY_AS_CONDITION',
      `${quote(categoryMatch.name)} is a category of ${
        view.id
      }, not an observable. A condition needs one of its observables.`,
      {
        field,
        suggestions: all
          .filter(({ category }) => category.name === categoryMatch.name)
          .map(({ name }) => name)
          .slice(0, 12),
      },
    );
  }
  const name = resolveName(wanted, {
    what: 'observable',
    candidates,
    chronicleId: view.id,
    field,
  });
  const found = all.filter((observable) => observable.name === name);
  if (found.length > 1) throw duplicate(view, name, field);
  const [{ category, stateEnd }] = found;
  if (category.kind === 'event') {
    throw new McpToolError(
      'EVENT_AS_CONDITION',
      `${quote(name)} belongs to ${quote(category.name)} in ${
        view.id
      }, an event category (catégorie ponctuelle): it has no duration, so "while ${name.slice(
        0,
        80,
      )}" cannot be computed. Use an observable of a state category as the condition, or list the events with get_readings and give their times to the user.`,
      { field },
    );
  }
  if (stateEnd) {
    throw new McpToolError(
      'STATE_END_AS_CONDITION',
      `${quote(
        name,
      )} only marks the end of a state and has no duration. Use the state itself, with state "off" if you need the time outside it.`,
      { field },
    );
  }
  if (category === target.category) {
    throw new McpToolError(
      'CONDITION_IN_TARGET',
      `${quote(name)} belongs to the target category ${quote(
        category.name,
      )}: only one state of a category is active at a time, so the result would say nothing. Take the condition from another category, or use kind "category".`,
      { field },
    );
  }
  return name;
}

const duplicate = (view: ChronicleView, name: string, field: string) =>
  new McpToolError(
    'AMBIGUOUS_NAME',
    `${quote(name)} appears several times in the protocol of ${
      view.id
    }. Readings refer to observables by name, so ActoGraph cannot tell them apart. Ask the user to rename one of them first.`,
    { field },
  );

const roundPercent = (value: number) => Math.round(value * 100) / 100;

export interface StatisticsTotal {
  category: string;
  observable: string | null;
  kind: 'state' | 'event';
  chronicles: number;
  durationMs: number | null;
  /** Part du temps observé cumulé des chroniques qui ont cette ligne. */
  percent: number | null;
  /** Moyenne des pourcentages : chaque chronique y pèse autant. */
  meanPercent: number | null;
  count: number;
}

/** Totaux par nom, sans tenir compte de la casse ni des accents. */
export function totalStatistics(
  results: readonly ChronicleStatistics[],
): StatisticsTotal[] {
  const totals = new Map<
    string,
    StatisticsTotal & { basisMs: number; percents: number[] }
  >();
  for (const { rows, basisMs } of results) {
    const seen = new Set<string>();
    for (const row of rows) {
      const key = JSON.stringify([
        foldName(row.category),
        row.observable === null ? null : foldName(row.observable),
        row.kind,
      ]);
      const total = totals.get(key) ?? {
        category: row.category,
        observable: row.observable,
        kind: row.kind,
        chronicles: 0,
        durationMs: row.durationMs === null ? null : 0,
        percent: null,
        meanPercent: null,
        count: 0,
        basisMs: 0,
        percents: [],
      };
      totals.set(key, total);
      total.count += row.count;
      if (row.durationMs !== null) {
        total.durationMs = (total.durationMs ?? 0) + row.durationMs;
      }
      if (row.percent !== null) total.percents.push(row.percent);
      // Deux lignes de même nom dans une chronique ne comptent son temps qu'une fois.
      if (!seen.has(key)) {
        total.chronicles += 1;
        total.basisMs += basisMs;
      }
      seen.add(key);
    }
  }
  return [...totals.values()].map(({ basisMs, percents, ...total }) => ({
    ...total,
    ...(total.durationMs !== null && {
      percent: roundPercent(
        basisMs > 0 ? (total.durationMs / basisMs) * 100 : 0,
      ),
      meanPercent: roundPercent(
        percents.reduce((sum, value) => sum + value, 0) /
          Math.max(1, total.chronicles),
      ),
    }),
  }));
}
