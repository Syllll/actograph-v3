import type { McpContext } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { parseChronicleId } from '../../contracts/ids';
import { ChronicleDeps, loadView } from './chronicle-view';
import { assertFits } from './limits';
import { quote, quoteList } from './names';
import {
  ChronicleStatistics,
  computeStatistics,
  StatisticsRequest,
  totalStatistics,
} from './statistics';
import { formatDuration } from './times';

/** Le calcul occupe le processus : au-delà, plusieurs appels. */
const MAX_READINGS = 200_000;

/** Réponse de `get_statistics`. */
export async function statisticsReport(
  ctx: McpContext,
  deps: ChronicleDeps,
  ids: string[],
  request: StatisticsRequest,
): Promise<Record<string, unknown>> {
  assertRequest(request);
  const unique = [...new Set(ids)];
  // Un identifiant invalide est refusé avant de lire quoi que ce soit.
  unique.forEach((id) => parseChronicleId(ctx.door, id));

  const results: ChronicleStatistics[] = [];
  const skipped: Array<{ id: string; code: string; message: string }> = [];
  let firstError: McpToolError | undefined;
  let readings = 0;
  for (const id of unique) {
    // Une lecture par chronique : le calcul se fait hors de la file d'écriture
    // de la base, que l'application attend.
    const view = await loadView(ctx, deps, id);
    readings += view.readings.length;
    if (readings > MAX_READINGS && unique.length > 1) {
      throw new McpToolError(
        'TOO_LARGE',
        `These chronicles hold more than ${MAX_READINGS} readings in total. Send fewer ids per call.`,
        { field: 'ids' },
      );
    }
    try {
      results.push(computeStatistics(view, request));
    } catch (error) {
      if (!(error instanceof McpToolError)) throw error;
      firstError ??= error;
      skipped.push({ id, code: error.code, message: error.message });
    }
    await new Promise((resolve) => setImmediate(resolve));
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
      rows: results.flatMap(({ view, rows }) =>
        rows.map((row) => [
          view.id,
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
function assertRequest(request: StatisticsRequest): void {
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
      ...new Set(
        results.flatMap(({ view }) => view.categories.map(({ name }) => name)),
      ),
    ];
    throw new McpToolError(
      'UNKNOWN_NAME',
      `No category named ${quote(category)} in ${
        results.length === 1 ? results[0].view.id : 'any of these chronicles'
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
  const missingCategoriesList = results.flatMap(({ view, missing }) =>
    missing.map((entry) => ({ id: view.id, ...entry })),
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
      .map(({ view }) => view.id)
      .join(', ');
  const empty = ids(({ view }) => !view.readings.length);
  if (empty) warnings.push(`No readings, so nothing to compute: ${empty}.`);
  const provisional = ids(
    ({ view, summary }) => view.readings.length && summary.provisional,
  );
  if (provisional) {
    warnings.push(
      `Provisional: no end reading in ${provisional}, so the last state stops at the last reading. The application may show no statistics until the end is set.`,
    );
  }
  const outside = ids(({ view }) => view.outside.size);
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
  const never = ids(({ summary }) => summary.matchingDurationMs === 0);
  if (never) {
    warnings.push(`The conditions are never met in: ${never}.`);
  }
  return warnings;
}
