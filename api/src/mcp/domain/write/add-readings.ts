/** Ajout d'un lot de relevés à une chronique, vérifié contre son protocole. */
import {
  freezeOriginalReadings,
  getLocalTimeZone,
  hasOnlyAutomaticStart,
  ORIGINAL_READINGS_META_KEY,
  ReadingTypeEnum,
  resolveGraphEditingPolicy,
} from '@actograph/core';
import { Observation } from '@core/observations/entities/observation.entity';
import { Protocol } from '@core/observations/entities/protocol.entity';
import { EntityManager, IsNull } from 'typeorm';
import { McpToolError } from '../../contracts/errors';
import { parseChronicleId } from '../../contracts/ids';
import type { McpCallContext, McpToolDeps } from '../../contracts/tool';
import {
  assertProtocolReadable,
  ChronicleView,
  toCoreReadings,
  toView,
} from '../read/chronicle-view';
import { quote } from '../read/names';
import { Clock, describeClock, formatTime } from '../read/times';
import { assertReadingsPerCall } from './chronicle-writer';
import { count } from './confirmations';
import { instantReader } from './instants';
import { listRows, Problems } from './problems';
import { addCategories, CategoryInput, ProtocolDraft } from './protocol-draft';
import {
  planReadings,
  ReadingInput,
  readingKey,
  reviewReadings,
  tally,
} from './reading-rows';
import { insertReadings, overwriteReadings } from './save-readings';
import { lacksEnd, planAddition } from './session-plan';
import type { LoadedChronicle } from './snapshot-codec';
import { canonicalTimeZone } from './time-zone';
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
  const outcome = await deps.write.writer.modify(
    ctx,
    {
      tool: 'add_readings',
      chronicleId: parseChronicleId(ctx.door, input.chronicleId),
      requestId: input.requestId,
      dryRun: input.dryRun,
      summary: `Added ${count(input.readings.length, 'reading')}`,
    },
    async (manager, before) => {
      const plan = planAdditionTo(ctx, before, input);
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
) {
  const view = toView(ctx, before);
  assertProtocolReadable(view);
  const problems = new Problems();
  const warnings: string[] = [];
  const adds = input.onUnknownObservable === 'add';

  const { clock, stored, sentOnly } = clockFor(
    ctx,
    view,
    input,
    problems,
    warnings,
  );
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
      'This chronicle has no end reading: ActoGraph shows no statistics until the user enters the end. Tell them.',
    );
  } else if (session.open) {
    warnings.push(
      'This chronicle was recorded live and never stopped: no end was added. Its analysis stops at the last reading until the user ends the recording in ActoGraph.',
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
    excludedFromAnalysis: describeExcluded(session.excluded),
    warnings,
  };
  return {
    session,
    items: planned.addedObservables.length ? draft.items : null,
    meta: metaAfter(before, stored),
    report,
  };
}

/**
 * Heures de la chronique. Un fuseau envoyé sert à lire cet envoi ; il n'est
 * enregistré que dans une chronique encore vide, où il ne change l'heure
 * affichée d'aucun relevé.
 */
function clockFor(
  { door }: McpCallContext,
  view: ChronicleView,
  { timeZone: sent }: AddReadingsInput,
  problems: Problems,
  warnings: string[],
): { clock: Clock | null; stored?: string; sentOnly?: boolean } {
  const { clock, chronicle } = view;
  if (clock.mode === 'chronometer') {
    if (sent !== undefined) {
      warnings.push(
        '"timeZone" was ignored: this chronicle uses elapsed times.',
      );
    }
    return { clock };
  }
  const asked = sent === undefined ? undefined : canonicalTimeZone(sent);
  if (sent !== undefined && !asked) {
    problems.add({
      field: 'timeZone',
      code: 'INVALID_TIME_ZONE',
      message: `timeZone: ${quote(
        sent,
      )} is not a time zone name. Send an IANA name such as "Europe/Paris", not an offset.`,
    });
    return { clock: null };
  }
  if (clock.timeZoneSource === 'stored') {
    if (asked && asked !== clock.timeZone) {
      problems.add({
        field: 'timeZone',
        code: 'TIME_ZONE_CONFLICT',
        message: `timeZone: this chronicle uses ${clock.timeZone}. Send its local times in that zone without "timeZone", or send instants with their offset.`,
      });
      return { clock: null };
    }
    return { clock };
  }
  if (!asked && door === 'web') {
    problems.add({
      field: 'timeZone',
      code: 'TIME_ZONE_REQUIRED',
      message:
        'timeZone: no time zone is stored in this chronicle. Send one, for example "Europe/Paris", after asking the user.',
    });
    return { clock: null };
  }
  const timeZone = asked ?? getLocalTimeZone();
  const { readings = [] } = chronicle;
  const empty = !readings.length || hasOnlyAutomaticStart(chronicle, readings);
  return empty
    ? {
        clock: { mode: 'calendar', timeZone, timeZoneSource: 'stored' },
        stored: timeZone,
      }
    : asked
    ? { clock: { ...clock, timeZone: asked }, sentOnly: true }
    : { clock };
}

/** `meta` à écrire, ou `null` si rien n'y change. */
function metaAfter(
  before: LoadedChronicle,
  timeZone: string | undefined,
): Record<string, unknown> | null {
  // Une observation enregistrée garde la copie de ses relevés d'origine, prise
  // avant la première modification, comme lors d'un ajustement sur le graphe.
  const freeze =
    before.readings.length > 0 &&
    !before.meta?.[ORIGINAL_READINGS_META_KEY] &&
    resolveGraphEditingPolicy({
      mode: before.mode,
      meta: before.meta,
      videoPath: before.hasVideo ? 'video' : null,
    }).keepOriginal;
  if (!freeze && !timeZone) return null;
  return {
    ...before.meta,
    ...(timeZone && { timeZone }),
    ...(freeze && {
      [ORIGINAL_READINGS_META_KEY]: freezeOriginalReadings(
        toCoreReadings(before),
        new Date(),
      ),
    }),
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
