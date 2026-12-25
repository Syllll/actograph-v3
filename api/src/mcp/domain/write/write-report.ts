import type { Door } from '../../contracts/context';
import { formatChronicleId, formatInterventionId } from '../../contracts/ids';
import { Clock, formatDuration, timeFields } from '../read/times';
import type { WriteOutcome } from './chronicle-writer';
import { count } from './confirmations';
import { writeLimit } from './limits';
import { MAX_ROWS } from './problems';
import type { SessionPlan } from './session-plan';

export type WriteAnswer = Record<string, unknown>;

/** Bornes de la séance après l'écriture, et ce qui a bougé. */
export function describeSession(
  plan: Pick<SessionPlan, 'bounds' | 'moved'>,
  clock: Clock,
) {
  if (!plan.bounds) return null;
  const { startMs, endMs } = plan.bounds;
  return {
    start: timeFields(startMs, clock),
    end: timeFields(endMs, clock),
    duration: formatDuration(endMs - startMs),
    ...(plan.moved.length && {
      changed: plan.moved.map(({ bound, fromMs, toMs }) => ({
        bound,
        from: fromMs === null ? null : timeFields(fromMs, clock),
        to: timeFields(toMs, clock),
      })),
    }),
  };
}

/** Relevés envoyés que le graphe et les statistiques ignorent. */
export function describeExcluded(rows: readonly number[]) {
  return {
    count: rows.length,
    ...(rows.length && {
      rows: rows.slice(0, MAX_ROWS),
      note: 'These readings of your call are stored, but they are outside the session: they appear neither in the graph nor in the statistics. Tell the user, or undo and send them again with a session that contains them.',
    }),
  };
}

/** Une annulation devenue impossible se dit, au moment où elle le devient. */
export function describeEvicted(evicted: number): string[] {
  if (!evicted) return [];
  const [what, days] = [
    count(evicted, 'older AI change'),
    writeLimit('retentionDays'),
  ];
  return [
    `${what} can no longer be undone: for ${days} days, ActoGraph keeps the state before the last ${writeLimit(
      'snapshotsPerChronicle',
    )} changes of each chronicle and before every large removal, within a storage limit. "history" says what can still be undone.`,
  ];
}

/** Réponse commune aux outils qui ajoutent des relevés. */
export function answer(
  door: Door,
  outcome: WriteOutcome<WriteAnswer>,
  dryRun = false,
): WriteAnswer {
  const result = outcome.evicted
    ? withWarnings(outcome.result, describeEvicted(outcome.evicted))
    : outcome.result;
  if (dryRun) {
    return {
      status: 'dry_run',
      message:
        'Nothing was written. Send the same call without "dryRun" to write it.',
      ...result,
    };
  }
  const { replayed, undone } = outcome;
  return {
    status: 'done',
    id: formatChronicleId(door, outcome.chronicleId),
    ...result,
    contentHash: outcome.contentHash,
    interventionId: formatInterventionId(door, outcome.interventionId),
    ...(replayed && {
      replayed: true,
      message: undone
        ? 'This "requestId" was already applied, then undone. Nothing was written now. To write it again, send a new "requestId".'
        : `This "requestId" was already applied: nothing was written again${
            result
              ? ', and this is the answer of the first call'
              : '. The details of the first answer are no longer kept'
          }.`,
    }),
  };
}

function withWarnings(
  result: WriteAnswer | null,
  added: readonly string[],
): WriteAnswer {
  const warnings = Array.isArray(result?.warnings) ? result?.warnings : [];
  return { ...result, warnings: [...(warnings ?? []), ...added] };
}
