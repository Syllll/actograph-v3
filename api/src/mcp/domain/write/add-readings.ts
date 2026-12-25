/** Ajout d'un lot de relevés à une chronique, vérifié contre son protocole. */
import {
  getCategoryGroup,
  hasOnlyAutomaticStart,
  ReadingTypeEnum,
} from '@actograph/core';
import { Observation } from '@core/observations/entities/observation.entity';
import { Protocol } from '@core/observations/entities/protocol.entity';
import { EntityManager, IsNull } from 'typeorm';
import { McpToolError } from '../../contracts/errors';
import { parseChronicleId } from '../../contracts/ids';
import type { McpCallContext, McpToolDeps } from '../../contracts/tool';
import { describeGroups, GROUPS_KEY } from '../category-groups';
import { assertProtocolReadable, toView } from '../read/chronicle-view';
import { quote } from '../read/names';
import { describeClock, formatTime } from '../read/times';
import { clockFor } from './chronicle-clock';
import { assertReadingsPerCall } from './chronicle-writer';
import { count } from './confirmations';
import { groupsChange } from './groups-draft';
import { instantReader } from './instants';
import { missingOriginals } from './originals';
import { listRows, Problems } from './problems';
import { addCategories, CategoryInput, ProtocolDraft } from './protocol-draft';
import { DeclaredBasis, readProtocolBasis } from './protocol-basis';
import {
  planReadings,
  ReadingInput,
  readingKey,
  reviewReadings,
  tally,
} from './reading-rows';
import { insertReadings, overwriteReadings } from './save-readings';
import { lacksEnd, planAddition } from './session-plan';
import { reviewPauses, reviewSpan } from './session-review';
import type { LoadedChronicle } from './snapshot-codec';
import {
  answer,
  describeExcluded,
  describeSession,
  WriteAnswer,
} from './write-report';

export interface AddReadingsInput {
  chronicleId: string;
  readings: ReadingInput[];
  timeZone?: string;
  onUnknownObservable?: 'error' | 'add';
  newCategories?: Array<Omit<CategoryInput, 'observables'>>;
  protocolBasis?: object;
  outOfBounds?: 'extend' | 'error';
  requestId?: string;
  dryRun?: boolean;
}

export async function addReadings(
  ctx: McpCallContext,
  input: AddReadingsInput,
  deps: Pick<McpToolDeps, 'write'>,
): Promise<WriteAnswer> {
  assertReadingsPerCall(input.readings.length);
  const declared = readProtocolBasis(
    !!input.newCategories?.length,
    input.protocolBasis,
  );
  let grouped = '';
  const outcome = await deps.write.writer.modify(
    ctx,
    {
      tool: 'add_readings',
      chronicleId: parseChronicleId(ctx.door, input.chronicleId),
      requestId: input.requestId,
      input,
      dryRun: input.dryRun,
      summary: () =>
        `Added ${count(input.readings.length, 'reading')}${grouped}`,
      protocolBasis: declared.basis,
    },
    async (manager, before) => {
      const plan = planAdditionTo(ctx, before, input, declared);
      grouped = plan.grouped;
      await save(manager, before, plan);
      return plan.report;
    },
  );
  return answer(ctx.door, outcome, input.dryRun);
}

function planAdditionTo(
  ctx: McpCallContext,
  before: LoadedChronicle,
  input: AddReadingsInput,
  declared: DeclaredBasis,
) {
  const view = toView(ctx, before);
  assertProtocolReadable(view);
  const problems = new Problems(declared.problems);
  const warnings: string[] = [];
  const adds = input.onUnknownObservable === 'add';

  const {
    clock,
    stored: storedZone,
    sentOnly,
  } = clockFor(ctx, view, input.timeZone, problems, warnings);
  const draft = new ProtocolDraft(view.items, before.meta);
  if (input.newCategories?.length) {
    if (adds) {
      addCategories(
        draft,
        input.newCategories,
        'newCategories',
        problems,
        warnings,
      );
    } else {
      problems.add({
        field: 'newCategories',
        code: 'INVALID_INPUT',
        message:
          'newCategories: only used with "onUnknownObservable": "add". Send both, or remove "newCategories".',
      });
    }
  }
  const planned = planReadings(
    input.readings,
    draft,
    clock && instantReader(clock),
    adds,
    problems,
    warnings,
  );
  // Une catégorie neuve sans observable ne servirait à rien.
  const unused = draft.items
    .slice(view.items.length)
    .filter(({ name }) =>
      planned.addedObservables.every(({ category }) => category !== name),
    );
  for (const category of unused) {
    draft.items.splice(draft.items.indexOf(category), 1);
    warnings.push(
      `The new category ${quote(
        category.name,
      )} was not created: no new observable uses it.`,
    );
  }

  // Un groupe nouveau se place après les autres.
  const stored = before.meta?.[GROUPS_KEY];
  const placed = draft.items
    .slice(view.items.length)
    .filter((category) => getCategoryGroup(category));
  const groups = placed.length
    ? groupsChange(stored, stored, view.items, draft.items)
    : {};

  const extend = input.outOfBounds !== 'error';
  const session = planAddition(before, planned.readings, extend);
  if (clock && !extend && session.excluded.length && session.bounds) {
    problems.add({
      field: `readings[${session.excluded[0]}].time`,
      code: 'OUTSIDE_SESSION',
      message: `${listRows(
        session.excluded,
      )}: outside the session of the chronicle (${formatTime(
        session.bounds.startMs,
        clock,
      )} to ${formatTime(
        session.bounds.endMs,
        clock,
      )}), so the graph and the statistics would ignore them. Check the dates, or send "outOfBounds": "extend" to move the start or the end.`,
      rows: session.excluded,
    });
  }
  problems.throwIfAny();
  if (!clock) throw new Error('Calendar chronicle without a time zone');
  if (session.noLongerCounted) {
    throw new McpToolError(
      'SESSION_INCONSISTENT',
      `The start and end readings of ${view.id} are in an unusual order: moving them would remove ${session.noLongerCounted} existing readings from the graph and the statistics. Nothing was written. Send "outOfBounds": "error" with readings inside the session, or tell the user to correct the start and end readings in ActoGraph.`,
    );
  }

  const known = new Set(
    view.readings
      .filter(({ type }) => type === ReadingTypeEnum.DATA)
      .map(({ dateTime, name }) => readingKey(dateTime.getTime(), name)),
  );
  warnings.push(
    ...reviewReadings(planned.readings, known, clock.mode === 'calendar'),
    ...reviewSpan(
      before.chronicleType,
      clock,
      // Un Début posé par l'application ne dit rien de l'observation.
      hasOnlyAutomaticStart(before, before.readings) ? null : view.bounds,
      session.bounds,
      session.rows.map(({ ms }) => ms),
    ),
    ...reviewPauses(
      before.meta,
      session.rows.map((row) => ({ ...row, sent: row.index !== undefined })),
    ),
  );
  if (session.nowCounted) {
    warnings.push(
      `${count(
        session.nowCounted,
        'existing reading was',
        'existing readings were',
      )} outside the session and now counted in the graph and the statistics, because the session was extended.`,
    );
  }
  if (
    session.moved.some(
      ({ bound, fromMs }) => bound === 'end' && fromMs === null,
    )
  ) {
    warnings.push(
      'The chronicle had no end: the end was set at the last reading, so the last state lasts 0 seconds. Ask the user when the observation really ended.',
    );
  } else if (lacksEnd(before, session)) {
    warnings.push(
      'This chronicle has no end reading: ActoGraph shows no statistics until it has an end. Ask the user when the observation ended, then send "closeRecording" with edit_chronicle.',
    );
  } else if (session.open) {
    warnings.push(
      'This chronicle was recorded live and never stopped: no end was added. Its analysis stops at the last reading until it has an end. Once the user says when the observation ended, send "closeRecording" with edit_chronicle.',
    );
  }

  const report = {
    name: before.name,
    ...describeClock(clock),
    ...(sentOnly && {
      timeZoneSource: 'sent',
      timeZoneNote:
        'This time zone was used to read this call. It is not stored, because the chronicle already has readings whose displayed hours would change: send it again next time.',
    }),
    session: describeSession(session, clock),
    readings: tally(planned.readings),
    ...(planned.matchedNames.length && { matchedNames: planned.matchedNames }),
    ...(planned.addedObservables.length && {
      addedObservables: planned.addedObservables,
    }),
    ...(placed.length && { groups: describeGroups(stored, draft.items) }),
    excludedFromAnalysis: describeExcluded(session.excluded),
    warnings,
  };
  return {
    session,
    items: planned.addedObservables.length ? draft.items : null,
    meta: metaAfter(before, storedZone, groups),
    grouped: placed
      .map(
        (category) =>
          `; put the new category ${quote(category.name)} in the group ${quote(
            getCategoryGroup(category) ?? '',
          )}`,
      )
      .join(''),
    report,
  };
}

/** `meta` à écrire, ou `null` si rien n'y change. */
function metaAfter(
  before: LoadedChronicle,
  timeZone: string | undefined,
  groups: Record<string, unknown>,
): Record<string, unknown> | null {
  const originals = missingOriginals(before);
  if (!originals && !timeZone && !Object.keys(groups).length) return null;
  return {
    ...before.meta,
    ...groups,
    ...(timeZone && { timeZone }),
    ...originals,
  };
}

async function save(
  manager: EntityManager,
  { id }: LoadedChronicle,
  { session, items, meta }: ReturnType<typeof planAdditionTo>,
): Promise<void> {
  if (meta) {
    await manager.update(
      Observation,
      { id },
      { meta: meta as Observation['meta'] },
    );
  }
  if (items) {
    const { affected } = await manager.update(
      Protocol,
      { observation: { id }, deletedAt: IsNull() },
      { items: JSON.stringify(items) },
    );
    if (!affected) {
      throw new McpToolError(
        'PROTOCOL_UNREADABLE',
        'This chronicle has no protocol to add observables to. Nothing was written. Tell the user to open it in ActoGraph.',
      );
    }
  }
  await overwriteReadings(manager, id, session.updates);
  await insertReadings(manager, id, session.inserts);
}
