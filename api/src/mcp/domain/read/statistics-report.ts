import { McpToolError } from '../../contracts/errors';
import { assertFits, isCalculationError } from './limits';
import { quote, quoteList } from './names';
import {
  ChronicleStatistics,
  StatisticsRequest,
  totalStatistics,
} from './statistics';
import { formatDuration } from './times';

/** Calcule une chronique, sur place ou dans un fil. */
export type Compute = (id: string) => Promise<ChronicleStatistics>;

/** Réponse de `get_statistics`. */
export async function statisticsReport(
  ids: readonly string[],
  request: StatisticsRequest,
  compute: Compute,
): Promise<Record<string, unknown>> {
  const results: ChronicleStatistics[] = [];
  const skipped: Array<{ id: string; code: string; message: string }> = [];
  let firstError: McpToolError | undefined;
  for (const id of ids) {
    try {
      results.push(await compute(id));
    } catch (error) {
      // Une chronique qui ne se calcule pas n'empêche pas les autres ; un fil
      // arrêté, si : aucune ne se calculerait plus.
      if (!(error instanceof McpToolError) || isCalculationError(error)) {
        throw error;
      }
      firstError ??= error;
      skipped.push({ id, code: error.code, message: error.message });
    }
  }
  if (firstError && !results.length) {
    throw skipped.length === 1
      ? firstError
      : new McpToolError(firstError.code, firstError.message, {
          ...firstError.details,
          skipped,
        });
  }
  assertCategoriesExist(results, request.categories);

  const general = request.kind === 'general';
  return assertFits(
    {
      kind: request.kind,
      columns: [
        'chronicle',
        'category',
        ...(general ? [] : ['observable']),
        'kind',
        'durationMs',
        'duration',
        'percent',
        'count',
        ...(general ? ['observablesUsed'] : []),
      ],
      rows: results.flatMap(({ id, rows }) =>
        rows.map((row) => [
          id,
          row.category,
          ...(general ? [] : [row.observable]),
          row.kind,
          row.durationMs,
          row.durationMs === null ? null : formatDuration(row.durationMs),
          row.percent,
          row.count,
          ...(general ? [row.observablesUsed] : []),
        ]),
      ),
      // Pour une seule chronique, les totaux répéteraient les lignes.
      ...(results.length > 1 && {
        totals: totalStatistics(results).map((total) => ({
          category: total.category,
          ...(total.observable !== null && { observable: total.observable }),
          kind: total.kind,
          chronicles: total.chronicles,
          ...(total.durationMs !== null && {
            durationMs: total.durationMs,
            duration: formatDuration(total.durationMs),
            percent: total.percent,
            meanPercent: total.meanPercent,
          }),
          count: total.count,
        })),
      }),
      chronicles: results.map(({ summary }) => summary),
      ...(skipped.length && { skipped }),
      ...missingCategories(results),
      warnings: warningsOf(results),
    },
    'Send fewer chronicle ids, name the categories you need in "categories", or use kind "general" (one row per category).',
  );
}

/** Demandes auxquelles le calcul répondrait par un chiffre trompeur. */
export function assertRequest(request: StatisticsRequest): void {
  const { kind, target, conditions, categories, operator, from, to } = request;
  if (kind !== 'conditional') {
    const field =
      target !== undefined
        ? 'target'
        : conditions
        ? 'conditions'
        : operator
        ? 'operator'
        : null;
    if (field) {
      throw new McpToolError(
        'INVALID_ARGUMENTS',
        `"${field}" is only used with kind "conditional". Change the kind, or remove it.`,
        { field },
      );
    }
    return;
  }
  if (categories) {
    throw new McpToolError(
      'INVALID_ARGUMENTS',
      'With kind "conditional", name the one category or observable to measure in "target" instead of "categories".',
      { field: 'categories' },
    );
  }
  if (target === undefined) {
    throw new McpToolError(
      'MISSING_TARGET',
      'With kind "conditional", "target" is required: the category (or observable) to measure while the conditions hold.',
      { field: 'target' },
    );
  }
  if (!conditions?.length) {
    const period = from !== undefined || to !== undefined;
    throw new McpToolError(
      'MISSING_CONDITIONS',
      period
        ? 'A period alone is not a condition: the conditional calculation would answer 0. To measure a period only, use kind "category" (or "general") with the same from/to.'
        : 'With kind "conditional", send at least one condition, such as {"observable": "Alarme", "state": "on"}. Without condition, use kind "category".',
      { field: 'conditions' },
    );
  }
}

/** Un nom absent partout est une faute de l'appel, pas un résultat. */
function assertCategoriesExist(
  results: ChronicleStatistics[],
  categories: string[] | undefined,
): void {
  categories?.forEach((category, index) => {
    const entries = results.map(({ missing }) =>
      missing.find((entry) => entry.category === category),
    );
    if (!entries.length || !entries.every(Boolean)) return;
    const suggestions = [
      ...new Set(entries.flatMap((entry) => entry?.suggestions ?? [])),
    ].slice(0, 5);
    const names = [
      ...new Set(results.flatMap(({ categoryNames }) => categoryNames)),
    ];
    throw new McpToolError(
      'UNKNOWN_NAME',
      `No category named ${quote(category)} in ${
        results.length === 1 ? results[0].id : 'any of these chronicles'
      }. ${
        suggestions.length
          ? `Did you mean ${quoteList(suggestions)}?`
          : names.length
          ? `Existing categories: ${quoteList(names)}.`
          : 'There are no categories.'
      }`,
      { field: `categories[${index}]`, suggestions },
    );
  });
}

function missingCategories(results: ChronicleStatistics[]) {
  const missingCategoriesList = results.flatMap(({ id, missing }) =>
    missing.map((entry) => ({ id, ...entry })),
  );
  return missingCategoriesList.length
    ? { missingCategories: missingCategoriesList }
    : {};
}

function warningsOf(results: ChronicleStatistics[]): string[] {
  const warnings: string[] = [];
  const ids = (test: (result: ChronicleStatistics) => unknown) =>
    results
      .filter(test)
      .map(({ id }) => id)
      .join(', ');
  const empty = ids(({ empty }) => empty);
  if (empty) warnings.push(`No readings, so nothing to compute: ${empty}.`);
  const provisional = ids(
    ({ empty, summary }) => !empty && summary.provisional,
  );
  if (provisional) {
    warnings.push(
      `Provisional: no end reading in ${provisional}, so the last state stops at the last reading. The application may show no statistics until the end is set.`,
    );
  }
  const outside = ids(({ summary }) => summary.excludedOutsideSession);
  if (outside) {
    warnings.push(
      `Some readings are outside the session and are not counted: ${outside}. See excludedOutsideSession.`,
    );
  }
  const unknown = ids(({ summary }) => summary.unknownObservableReadings);
  if (unknown) {
    warnings.push(
      `Some readings use names that are not in the protocol and are not counted: ${unknown}. See unknownObservableReadings.`,
    );
  }
  if (new Set(results.map(({ summary }) => summary.pauses)).size > 1) {
    warnings.push(
      'Pauses are counted in some chronicles and excluded in others, so percentages are not on the same basis. Send "pauses" to use one rule for all.',
    );
  }
  const gapRules = results.flatMap(({ summary }) => summary.sessionGaps ?? []);
  if (new Set(gapRules).size > 1) {
    warnings.push(
      'The time between sessions is counted in some chronicles and excluded in others (see sessionGaps), so percentages are not on the same basis. This is a setting of each chronicle, on its Statistics page.',
    );
  }
  const atEnd = ids(({ summary }) => summary.readingsExactlyAtEnd);
  if (atEnd) {
    warnings.push(
      `Some readings are exactly at the end of the period: ${atEnd}. They belong to the next period and are not counted here (see readingsExactlyAtEnd). To count them, send a "to" one second later.`,
    );
  }
  const never = ids(({ summary }) => summary.matchingDurationMs === 0);
  if (never) {
    warnings.push(`The conditions are never met in: ${never}.`);
  }
  return warnings;
}
