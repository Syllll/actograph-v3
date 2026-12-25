/**
 * Chronique complète en un appel : protocole, bornes et relevés. Tout est
 * vérifié en mémoire d'abord ; l'écriture suit, dans la transaction de
 * `ChronicleWriter`. Les lignes écrites sont celles de `ObservationService`
 * (chronique, protocole, relevés, graphe) : sans la ligne du protocole, ou sans
 * celle du graphe, l'application n'ouvre pas la chronique.
 */
import {
  buildChronicleCreation,
  CHRONICLE_TIME_BASIS_MODES,
  getChronicleTypeDefinition,
  getLocalTimeZone,
  normalizeCategoryGroups,
  ObservationType,
  validateProtocolStructure,
} from '@actograph/core';
import { ActivityGraph } from '@core/observations/entities/activity-graph.entity';
import { Observation } from '@core/observations/entities/observation.entity';
import { Protocol } from '@core/observations/entities/protocol.entity';
import { EntityManager } from 'typeorm';
import { parseChronicleId } from '../../contracts/ids';
import type { McpCallContext, McpToolDeps } from '../../contracts/tool';
import { describeGroups, GROUPS_KEY } from '../category-groups';
import { assertProtocolReadable, toView } from '../read/chronicle-view';
import { Clock, formatTime } from '../read/times';
import { assertReadingsPerCall } from './chronicle-writer';
import { count, quoteName } from './confirmations';
import { groupsChange } from './groups-draft';
import { instantReader } from './instants';
import { Problems } from './problems';
import {
  CategoryInput,
  checkDescription,
  copyItems,
  draftProtocol,
  ProtocolDraft,
} from './protocol-draft';
import {
  PlannedReading,
  planReadings,
  ReadingInput,
  reviewReadings,
  tally,
} from './reading-rows';
import { DeclaredBasis, readProtocolBasis } from './protocol-basis';
import { insertReadings } from './save-readings';
import { reviewSpan } from './session-review';
import { defaultBounds, planNewSession } from './session-plan';
import { cleanName, TEXT_LIMITS } from './text';
import { requestedTimeZone } from './time-zone';
import {
  answer,
  describeExcluded,
  describeSession,
  WriteAnswer,
} from './write-report';

/**
 * Types qu'une IA peut créer. Une chronique vidéo n'existe pas sans son
 * fichier, que l'IA ne peut pas désigner.
 */
export const CREATABLE_TYPES = [
  'manual',
  'parcours',
  'direct',
  'chronometer',
] as const;

export interface CreateChronicleInput {
  name: string;
  description?: string;
  mode: 'calendar' | 'chronometer';
  timeZone?: string;
  type?: typeof CREATABLE_TYPES[number];
  protocol?: CategoryInput[];
  copyProtocolFrom?: string;
  protocolBasis?: object;
  session?: { start?: string; end?: string };
  readings?: ReadingInput[];
  requestId?: string;
  dryRun?: boolean;
}

export async function createChronicle(
  ctx: McpCallContext,
  input: CreateChronicleInput,
  deps: Pick<McpToolDeps, 'chronicles' | 'write'>,
): Promise<WriteAnswer> {
  assertReadingsPerCall(input.readings?.length ?? 0);
  const declared = readProtocolBasis(
    input.protocol !== undefined,
    input.protocolBasis,
  );
  const outcome = await deps.write.writer.create(
    ctx,
    {
      tool: 'create_chronicle',
      requestId: input.requestId,
      input,
      dryRun: input.dryRun,
      summary: `Created ${quoteName(input.name)} with ${count(
        input.readings?.length ?? 0,
        'reading',
      )}`,
      protocolBasis: declared.basis,
    },
    async (manager) => {
      const plan = await planCreation(ctx, input, declared, deps, manager);
      const chronicleId = await save(manager, ctx.userId, plan);
      return { chronicleId, result: plan.report };
    },
  );
  return answer(ctx.door, outcome, input.dryRun);
}

async function planCreation(
  ctx: McpCallContext,
  input: CreateChronicleInput,
  declared: DeclaredBasis,
  { chronicles }: Pick<McpToolDeps, 'chronicles'>,
  manager: EntityManager,
) {
  const problems = new Problems(declared.problems);
  const warnings: string[] = [];
  const { mode, type = 'manual' } = input;
  const rows = input.readings ?? [];

  const name = cleanName(input.name);
  if (!name || name.length > TEXT_LIMITS.chronicleName) {
    problems.add({
      field: 'name',
      code: 'INVALID_NAME',
      message: `name: send a name of 1 to ${TEXT_LIMITS.chronicleName} characters.`,
    });
  }
  const description = checkDescription(
    input.description,
    'description',
    problems,
  );
  const { timeBasis } = getChronicleTypeDefinition(type);
  if (timeBasis !== 'any' && timeBasis !== mode) {
    problems.add({
      field: 'mode',
      code: 'MODE_MISMATCH',
      message: `mode: a chronicle of type "${type}" always uses "${timeBasis}". Send that mode, or the type "manual", which accepts both.`,
    });
  }
  const zone = requestedTimeZone(ctx.door, mode, input.timeZone, problems);
  const clock: Clock | null =
    mode === 'chronometer'
      ? { mode }
      : zone && { mode, timeZone: zone.timeZone, timeZoneSource: 'stored' };

  const { meta } = buildChronicleCreation(type, { timeBasis: mode });
  // L'interface l'écrit dans les deux modes ; sur le web, le fuseau du serveur
  // ne dirait rien de l'utilisateur.
  if (zone) meta.timeZone = zone.timeZone;
  else if (ctx.door === 'desktop') meta.timeZone = getLocalTimeZone();

  let protocolDescription: string | null = null;
  let draft: ProtocolDraft;
  if (input.copyProtocolFrom !== undefined && input.protocol === undefined) {
    const id = parseChronicleId(ctx.door, input.copyProtocolFrom);
    const source = toView(ctx, await chronicles.load(manager, ctx.userId, id));
    assertProtocolReadable(source);
    draft = new ProtocolDraft(copyItems(source.items), meta);
    protocolDescription = source.chronicle.protocol?.description ?? null;
    // L'ordre et les titres des groupes de catégories vont avec le protocole.
    const groups = normalizeCategoryGroups(source.chronicle.meta?.[GROUPS_KEY]);
    if (groups.length) meta[GROUPS_KEY] = groups;
    if (!validateProtocolStructure(draft.items).valid) {
      problems.add({
        field: 'copyProtocolFrom',
        code: 'PROTOCOL_INVALID',
        message: `copyProtocolFrom: the protocol of ${source.id} has unnamed or duplicate items, which readings could not refer to. Read it with get_chronicle, correct it, and send it in "protocol".`,
      });
    }
  } else {
    if (input.protocol === undefined || input.copyProtocolFrom !== undefined) {
      problems.add({
        field: 'protocol',
        code: 'PROTOCOL_REQUIRED',
        message:
          'Send either "protocol" (the categories) or "copyProtocolFrom" (the id of a chronicle whose protocol is reused), not both and not neither.',
      });
    }
    draft = draftProtocol(input.protocol ?? [], meta, problems, warnings);
    Object.assign(meta, groupsChange(undefined, undefined, [], draft.items));
  }

  const readInstant = clock && instantReader(clock);
  const planned = planReadings(
    rows,
    draft,
    readInstant,
    false,
    problems,
    warnings,
  );
  const bounds =
    clock && planBounds(input, clock, planned.readings, rows.length, problems);
  problems.throwIfAny();
  if (!clock) throw new Error('Calendar chronicle without a time zone');

  // Dernier filet : nos propres contrôles sont plus complets et mieux dits.
  if (!validateProtocolStructure(draft.items).valid) {
    throw new Error('Invalid protocol after validation');
  }
  const session = planNewSession(planned.readings, bounds);
  warnings.push(
    ...reviewReadings(planned.readings, new Set(), mode === 'calendar'),
    ...reviewSpan(
      type,
      clock,
      null,
      session.bounds,
      session.rows.map(({ ms }) => ms),
    ),
  );
  if (bounds && input.session?.end === undefined) {
    warnings.push(
      `No end was sent, so the end is the last reading (${formatTime(
        bounds.endMs,
        clock,
      )}) and the last state lasts 0 seconds. Ask the user when the observation really ended.`,
    );
  }

  const endMarkers = draft.endMarkers();
  const groups = describeGroups(meta[GROUPS_KEY], draft.items);
  return {
    name,
    description,
    mode: CHRONICLE_TIME_BASIS_MODES[mode],
    meta,
    items: draft.items,
    protocolDescription,
    session,
    report: {
      name,
      type,
      mode,
      ...(clock.mode === 'calendar' && zone && describeZone(zone)),
      session: describeSession(session, clock),
      protocol: {
        categories: draft.items.length,
        observables: draft.observables().length - endMarkers.length,
        ...(endMarkers.length && {
          endMarkers,
          endMarkersNote:
            'A state lasts until the next one of its category. To end it without starting another, add a reading with the end marker of the category.',
        }),
        ...(groups.length && { groups }),
      },
      readings: tally(planned.readings),
      ...(planned.matchedNames.length && {
        matchedNames: planned.matchedNames,
      }),
      excludedFromAnalysis: describeExcluded(session.excluded),
      warnings,
    },
  };
}

function describeZone(zone: { timeZone: string; assumed: boolean }) {
  return {
    timeZone: zone.timeZone,
    ...(zone.assumed && {
      timeZoneNote:
        'No time zone was sent: the time zone of this computer was used. Tell the user, and undo and create again if the observation took place in another one.',
    }),
  };
}

/** Bornes demandées, complétées par le premier et le dernier relevé. */
function planBounds(
  { session = {} }: CreateChronicleInput,
  clock: Clock,
  readings: readonly PlannedReading[],
  rowCount: number,
  problems: Problems,
): { startMs: number; endMs: number } | null {
  const readInstant = instantReader(clock);
  const read = (bound: 'start' | 'end') => {
    const text = session[bound];
    const field = `session.${bound}`;
    return text === undefined
      ? undefined
      : problems.try(field, () => readInstant(text, field));
  };
  const start = read('start');
  const end = read('end');
  if (!rowCount) {
    if (session.start === undefined && session.end === undefined) return null;
    if (session.start === undefined || session.end === undefined) {
      problems.add({
        field: 'session',
        code: 'INVALID_SESSION',
        message:
          'session: without readings, send both "start" and "end", or leave "session" out.',
      });
      return null;
    }
    if (start === undefined || end === undefined) return null;
    return ordered(start, end, problems);
  }
  // Une heure illisible est déjà notée ; les bornes n'auraient pas de sens.
  if (readings.length < rowCount) return null;
  if (session.start !== undefined && start === undefined) return null;
  if (session.end !== undefined && end === undefined) return null;
  const { startMs, endMs } = defaultBounds(readings);
  const from = start ?? startMs;
  // Un seul relevé, au début même : la fin supposée le suit de peu.
  const last = end ?? (from === endMs ? endMs + 1 : endMs);
  return ordered(from, last, problems);
}

function ordered(startMs: number, endMs: number, problems: Problems) {
  if (startMs < endMs) return { startMs, endMs };
  problems.add({
    field: 'session',
    code: 'INVALID_SESSION',
    message:
      'session: the start must be before the end. When a bound is not sent, it is the first or the last reading. Check the dates of the session and of the readings.',
  });
  return null;
}

async function save(
  manager: EntityManager,
  userId: number,
  plan: Awaited<ReturnType<typeof planCreation>>,
): Promise<number> {
  const { id } = await manager.save(
    manager.create(Observation, {
      user: { id: userId },
      name: plan.name,
      description: plan.description,
      mode: plan.mode,
      meta: plan.meta,
      type: ObservationType.Normal,
    }),
  );
  const observation = { id };
  await manager.save(
    manager.create(Protocol, {
      observation,
      name: `Protocol - ${plan.name}`,
      description: plan.protocolDescription,
      items: JSON.stringify(plan.items),
    }),
  );
  await insertReadings(manager, id, plan.session.inserts);
  await manager.save(manager.create(ActivityGraph, { observation }));
  return id;
}
