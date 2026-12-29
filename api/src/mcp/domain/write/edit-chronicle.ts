/**
 * Modifie la chronique elle-même : nom, description, type, fuseau, annotations,
 * réglages du graphe, et Fin d'un enregistrement laissé ouvert. Tout tient en une intervention.
 */
import {
  CHRONICLE_TIME_BASIS_MODES,
  ChronicleConversionBlocker,
  ChronicleConversionEffect,
  ChronicleTypeId,
  EXCHANGE_CHRONOMETER_ZERO_MS,
  getChronicleTypeDefinition,
  hasMissingStopReading,
  hasOnlyAutomaticStart,
  isRecordingActiveFromReadings,
  planChronicleConversion,
  shiftAnnotations,
} from '@actograph/core';
import { parseChronicleId } from '../../contracts/ids';
import type { McpCallContext, McpToolDeps } from '../../contracts/tool';
import {
  assertProtocolReadable,
  ChronicleView,
  toCoreReadings,
  toView,
} from '../read/chronicle-view';
import { describeGraphSettings } from '../read/graph-settings';
import { quote } from '../read/names';
import {
  Clock,
  clockOf,
  describeClock,
  formatTime,
  timeFields,
} from '../read/times';
import { AnnotationsInput, editAnnotations } from './annotation-edits';
import { AnnotationsDraft } from './annotations-draft';
import { clockFor } from './chronicle-clock';
import { quoteName } from './confirmations';
import type { CREATABLE_TYPES } from './create-chronicle';
import {
  editGraphSettings,
  GraphInput,
  graphUsesTimes,
} from './graph-settings';
import { instantReader, InstantReader } from './instants';
import { Problems } from './problems';
import { checkDescription, ProtocolDraft } from './protocol-draft';
import { msOf, ReadingsDraft } from './readings-draft';
import { ChronicleTarget, changesOf, saveChanges } from './save-changes';
import { reviewSpan } from './session-review';
import type { LoadedChronicle } from './snapshot-codec';
import { cleanName, TEXT_LIMITS } from './text';
import { canonicalTimeZone } from './time-zone';
import { answer, describeSession, WriteAnswer } from './write-report';

export interface EditChronicleInput {
  chronicleId: string;
  set?: {
    name?: string;
    description?: string;
    timeZone?: string;
    type?: typeof CREATABLE_TYPES[number];
  };
  annotations?: AnnotationsInput;
  graph?: GraphInput;
  closeRecording?: { end?: string };
  requestId?: string;
  dryRun?: boolean;
}

export async function editChronicle(
  ctx: McpCallContext,
  input: EditChronicleInput,
  deps: Pick<McpToolDeps, 'write'>,
): Promise<WriteAnswer> {
  const { requestId, dryRun } = input;
  let summary = '';
  const outcome = await deps.write.writer.modify(
    ctx,
    {
      tool: 'edit_chronicle',
      chronicleId: parseChronicleId(ctx.door, input.chronicleId),
      requestId,
      input,
      dryRun,
      touchesDisplay: input.graph !== undefined,
      summary: () => summary,
    },
    async (manager, before) => {
      const edit = new ChronicleEdit(ctx, toView(ctx, before), before, input);
      const { target, report } = edit.run();
      summary = edit.sentences.join('; ');
      await saveChanges(manager, before, changesOf(before, target));
      return report;
    },
  );
  return answer(ctx.door, outcome, dryRun);
}

class ChronicleEdit {
  readonly sentences: string[] = [];

  private readonly problems = new Problems();
  private readonly warnings: string[] = [];
  private readonly draft: ReadingsDraft;
  private readonly protocol: ProtocolDraft;
  private readonly annotations: AnnotationsDraft;
  private readonly target: ChronicleTarget & {
    meta: Record<string, unknown>;
  } = { meta: {}, keepOriginals: false };
  private readonly report: Record<string, unknown> = {};

  constructor(
    private readonly ctx: McpCallContext,
    private readonly view: ChronicleView,
    private readonly before: LoadedChronicle,
    private readonly input: EditChronicleInput,
  ) {
    this.draft = new ReadingsDraft(before);
    this.protocol = new ProtocolDraft(view.items, before.meta);
    this.annotations = new AnnotationsDraft(before, this.protocol.items);
  }

  run() {
    const { input, target, problems, view, draft } = this;
    const { set = {}, annotations, graph, closeRecording } = input;
    this.setTexts(set);
    // Le type d'abord : il décide si la chronique a des dates ou des durées.
    if (set.type !== undefined) this.setType(set.type);
    const { clock, read } = this.clock();
    if (closeRecording) this.close(closeRecording.end, clock, read);
    if (annotations) {
      assertProtocolReadable(view);
      this.editAnnotations(annotations, clock, read);
    }
    if (graph) this.editGraph(graph, clock, read);
    problems.throwIfAny();

    if (closeRecording) {
      this.warnings.push(
        ...reviewSpan(
          this.before.chronicleType,
          clock,
          new ReadingsDraft(this.before).session().bounds,
          draft.session().bounds,
          draft.rows.map(msOf),
        ),
      );
    }
    const counted = draft.counted('now');
    const excluded = draft.data().filter(({ id }) => !counted.has(id)).length;
    return {
      target: {
        ...target,
        readings: draft.rows,
        meta: { ...target.meta, ...this.annotations.metaChange() },
      },
      report: {
        name: target.name ?? this.before.name,
        ...describeClock(clock),
        ...this.report,
        session: describeSession(draft.session(), clock),
        excludedFromAnalysis: { count: excluded },
        warnings: [...new Set(this.warnings)],
      },
    };
  }

  private setTexts({ name: sent, description }: Record<string, any>): void {
    const { problems, target } = this;
    if (sent !== undefined) {
      const name = cleanName(sent);
      if (!name || name.length > TEXT_LIMITS.chronicleName) {
        problems.add({
          field: 'set.name',
          code: 'INVALID_NAME',
          message: `set.name: send a name of 1 to ${TEXT_LIMITS.chronicleName} characters.`,
        });
      }
      target.name = name;
      this.report.previousName = this.before.name;
      this.sentences.push(
        `Renamed ${quoteName(this.before.name)} to ${quoteName(name)}`,
      );
    }
    if (description !== undefined) {
      target.description = checkDescription(
        description,
        'set.description',
        problems,
      );
      this.sentences.push('Changed the description');
    }
  }

  /** Seuls les refus et le PATCH de `@actograph/core` décident. */
  private setType(type: ChronicleTypeId): void {
    const { before, draft, problems, target, warnings } = this;
    const readings = toCoreReadings(before);
    const automatic = hasOnlyAutomaticStart(before, readings);
    const live =
      getChronicleTypeDefinition(before.chronicleType).entry === 'live';
    const plan = planChronicleConversion(
      {
        mode: before.mode,
        meta: before.meta,
        // Le chemin ne sort jamais du serveur ; seule sa présence compte.
        videoPath: before.hasVideo ? 'video' : null,
      },
      type,
      {
        hasReadings: readings.length > 0 && !automatic,
        recording:
          live &&
          !this.input.closeRecording &&
          isRecordingActiveFromReadings(readings),
        recordingStarted: readings.length > 0 && !automatic,
      },
    );
    const refusals = plan.needsVideoFile
      ? ['only the user can attach a video file, in ActoGraph.']
      : plan.blockers.map((blocker) => blockers[blocker]);
    if (refusals.length || !plan.patch) {
      problems.add({
        field: 'set.type',
        code: 'CONVERSION_REFUSED',
        message: `set.type: a chronicle of type "${
          plan.from
        }" cannot become "${type}": ${refusals.join(' Also: ')}`,
      });
      return;
    }
    const { mode, meta } = plan.patch;
    Object.assign(target.meta, meta);
    if (mode !== undefined) {
      target.mode = mode;
      // Comme l'application : l'origine d'avant devient celle d'après.
      const { state } = this.annotations;
      if (!state.readOnly && state.items.length) {
        const zero = EXCHANGE_CHRONOMETER_ZERO_MS;
        const from = automatic
          ? msOf(before.readings[0])
          : Math.min(...state.items.map(({ at }) => at));
        const delta =
          mode === CHRONICLE_TIME_BASIS_MODES.calendar
            ? Date.now() - zero
            : zero - from;
        this.annotations.state = shiftAnnotations(state, delta);
        warnings.push(
          'The annotations were moved to the new time origin, with the same distances between them.',
        );
      }
    }
    if (plan.dropsAutomaticStart && automatic) {
      draft.remove(new Set(readings.map(({ id }) => id as number)));
    }
    for (const effect of plan.effects) {
      const text = effects[effect];
      if (text) warnings.push(text);
    }
    this.report.typeChange = { from: plan.from, to: type };
    this.sentences.push(`Changed the type from ${plan.from} to ${type}`);
  }

  /**
   * Heures de la chronique telle qu'elle sera : un fuseau réglé par cet appel
   * sert aussi à lire ses heures.
   */
  private clock(): { clock: Clock; read: InstantReader | null } {
    const { ctx, input, view, before, target, problems, warnings } = this;
    const current: Clock = target.mode
      ? clockOf(
          {
            mode: target.mode as Clock['mode'],
            meta: { ...before.meta, ...target.meta },
          },
          ctx.door,
        )
      : view.clock;
    const sent = input.set?.timeZone;
    if (sent !== undefined) {
      const timeZone = canonicalTimeZone(sent);
      if (current.mode === 'chronometer' || !timeZone) {
        problems.add({
          field: 'set.timeZone',
          code:
            current.mode === 'chronometer'
              ? 'NO_TIME_ZONE'
              : 'INVALID_TIME_ZONE',
          message:
            current.mode === 'chronometer'
              ? 'set.timeZone: this chronicle uses elapsed times, which have no time zone.'
              : `set.timeZone: ${quote(
                  sent,
                )} is not a time zone name. Send an IANA name such as "Europe/Paris", not an offset.`,
        });
        return { clock: current, read: null };
      }
      const clock: Clock = {
        mode: 'calendar',
        timeZone,
        timeZoneSource: 'stored',
      };
      this.describeZone(current, clock);
      return { clock, read: instantReader(clock) };
    }
    const { closeRecording, annotations, graph } = input;
    const usesTimes =
      closeRecording?.end !== undefined ||
      annotations?.add?.length ||
      annotations?.update?.some(({ at, to }) => at ?? to) ||
      (graph && graphUsesTimes(graph));
    if (!usesTimes) return { clock: current, read: null };
    const { clock, stored } = clockFor(
      ctx,
      { ...view, clock: current },
      undefined,
      problems,
      warnings,
    );
    if (stored) target.meta.timeZone = stored;
    return { clock: clock ?? current, read: clock && instantReader(clock) };
  }

  private describeZone(
    old: Clock & { mode: 'calendar' },
    clock: Clock & { mode: 'calendar' },
  ): void {
    const { view, target, warnings } = this;
    target.meta.timeZone = clock.timeZone;
    if (old.timeZoneSource === 'stored' && old.timeZone === clock.timeZone) {
      return;
    }
    const [first] = view.readings;
    const ms = first?.dateTime.getTime();
    this.report.timeZoneChange = {
      from: old.timeZone,
      fromSource: old.timeZoneSource,
      to: clock.timeZone,
      ...(first && {
        firstReading: {
          instant: first.dateTime.toISOString(),
          before: formatTime(ms, old),
          after: formatTime(ms, clock),
        },
      }),
    };
    if (first && old.timeZone !== clock.timeZone) {
      warnings.push(
        `The time zone changes the hours shown, not the instants stored: the first reading was shown at ${formatTime(
          ms,
          old,
        )}, it is now shown at ${formatTime(
          ms,
          clock,
        )}. If the hours shown before were the right ones, the readings must also be shifted, with "shift" in edit_readings: tell the user.`,
      );
    }
    this.sentences.push(`Set the time zone to ${clock.timeZone}`);
  }

  private close(
    end: string | undefined,
    clock: Clock,
    read: InstantReader | null,
  ): void {
    const { before, draft, problems, warnings } = this;
    const field = 'closeRecording';
    const readings = toCoreReadings(before);
    const refuse = (code: string, message: string) =>
      problems.add({ field, code, message: `${field}: ${message}` });
    if (!readings.length || hasOnlyAutomaticStart(before, readings)) {
      refuse(
        'NOT_STARTED',
        'this chronicle has no reading yet, so there is nothing to close.',
      );
      return;
    }
    if (!hasMissingStopReading(readings)) {
      refuse('ALREADY_CLOSED', 'this chronicle already has its end reading.');
      return;
    }
    const last = Math.max(...before.readings.map(msOf));
    const start = Math.min(...before.readings.map(msOf));
    let endMs: number | undefined;
    if (end === undefined) {
      endMs = last > start ? last : last + 1;
      warnings.push(
        `The end was set at the last reading, ${formatTime(
          last,
          clock,
        )}, so the last state lasts 0 seconds. Ask the user when the observation really ended.`,
      );
    } else if (read) {
      endMs = problems.try(`${field}.end`, () => read(end, `${field}.end`));
      if (endMs !== undefined && (endMs < last || endMs === start)) {
        refuse(
          'END_BEFORE_LAST_READING',
          `"end" must be after the last reading, ${formatTime(
            last,
            clock,
          )}: later readings would no longer count.`,
        );
        return;
      }
    }
    if (endMs === undefined) return;
    draft.close(endMs);
    this.report.recordingClosed = timeFields(endMs, clock);
    this.sentences.push(`Set the end at ${formatTime(endMs, clock)}`);
  }

  private editGraph(
    input: GraphInput,
    clock: Clock,
    read: InstantReader | null,
  ): void {
    const { before, draft, target, problems, warnings } = this;
    const current = { ...before.meta, ...target.meta };
    const { meta, changed } = editGraphSettings(input, {
      meta: current,
      bounds: draft.session().bounds,
      clock,
      read,
      problems,
      warnings,
    });
    Object.assign(target.meta, meta);
    this.report.graph = describeGraphSettings({ ...current, ...meta }, clock);
    if (changed.length) {
      this.sentences.push(`Changed the graph display: ${changed.join(', ')}`);
    }
  }

  private editAnnotations(
    input: AnnotationsInput,
    clock: Clock,
    read: InstantReader | null,
  ): void {
    const { annotations, protocol, draft, problems } = this;
    const done = editAnnotations(input, {
      annotations,
      protocol,
      bounds: draft.session().bounds,
      clock,
      read,
      problems,
    });
    if (!done) return;
    const { addedIds, updated, removed } = done;
    const texts = annotations.changedTexts();
    const { visible } = annotations.state;
    const shown = annotations.visibleChanged() ? { visible } : {};
    if (addedIds.length && !visible) {
      this.warnings.push(
        'All the annotations of this chronicle are hidden, so the graph does not show the new ones. "visible": true in "annotations" shows them: ask the user.',
      );
    }
    this.report.annotations = {
      added: addedIds.length,
      updated,
      removed,
      total: annotations.state.items.length,
      ...shown,
      ...Object.fromEntries(texts.map((key) => [`${key}Changed`, true])),
      // Tirés au sort : ceux d'un essai ne seront pas ceux de l'écriture.
      ...(!this.input.dryRun && addedIds.length && { addedIds }),
    };
    this.sentences.push(
      [
        `Annotations: ${addedIds.length} added, ${updated} changed, ${removed} removed`,
        ...texts.map((key) => `${key} changed`),
        ...('visible' in shown ? [visible ? 'all shown' : 'all hidden'] : []),
      ].join(', '),
    );
  }
}

const blockers: Record<ChronicleConversionBlocker, string> = {
  sameType: 'it already has this type.',
  timeBasisHasReadings:
    'it has readings, and dates cannot be turned into elapsed times or the reverse. Create another chronicle with create_chronicle.',
  entryToLiveHasReadings:
    'it has readings typed by hand, and only an empty chronicle can switch to live recording. Keep it typed by hand, or create another chronicle with create_chronicle.',
  timeBasisHasVideo: 'its times follow a video.',
  entryWhileRecording:
    'its recording was never stopped. Send "closeRecording" in the same call.',
  videoRecordingStarted: 'its recording has already started.',
  videoCannotBeRemoved: 'it has a video, which cannot be removed.',
};

const effects: Partial<Record<ChronicleConversionEffect, string>> = {
  entryToManual:
    'Readings are now typed by hand in this chronicle, not recorded live.',
  entryToLive:
    'Readings are now recorded live in this chronicle: the user starts it in ActoGraph.',
  timeBasisToChronometer: 'This chronicle now uses elapsed times.',
  timeBasisToCalendar: 'This chronicle now uses dates and clock times.',
  videoHidden:
    'The video stays attached but its player is no longer shown in this type.',
};
