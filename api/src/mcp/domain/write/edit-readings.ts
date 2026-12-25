/**
 * Corrige des relevés d'une chronique : plusieurs opérations, appliquées dans
 * l'ordre en mémoire, vérifiées ensemble, puis écrites en une intervention.
 */
import { isStateEndObservable, type RangeEditErrorCode } from '@actograph/core';
import { parseChronicleId } from '../../contracts/ids';
import type { SnapshotReading } from '../../contracts/snapshot';
import type { McpCallContext, McpToolDeps } from '../../contracts/tool';
import { assertProtocolReadable, toView } from '../read/chronicle-view';
import { quote } from '../read/names';
import {
  Clock,
  describeClock,
  formatDuration,
  formatTime,
  parsePeriodBound,
} from '../read/times';
import { AnnotationsDraft, RowMove } from './annotations-draft';
import { clockFor } from './chronicle-clock';
import { assertReadingsPerCall } from './chronicle-writer';
import { count } from './confirmations';
import { instantReader, InstantReader } from './instants';
import { NameIndex } from './name-index';
import { MAX_ROWS, Problems } from './problems';
import {
  checkDescription,
  findCategory,
  findObservable,
  KnownObservable,
  ProtocolDraft,
} from './protocol-draft';
import { commentName, readingKey } from './reading-rows';
import { msOf, Placement, ReadingsDraft } from './readings-draft';
import { planReplacement, RangeRow } from './replace-range';
import { changesOf, guardEmptying, saveChanges } from './save-changes';
import { reviewPauses, reviewSpan } from './session-review';
import {
  findReadingName,
  findReadings,
  Selector,
  selectReadings,
} from './select-readings';
import { isStorable, parseShift, shifter } from './shift-duration';
import type { LoadedChronicle } from './snapshot-codec';
import { answer, describeSession, WriteAnswer } from './write-report';

type OutOfBounds = 'extend' | 'error';

interface ReadingChange {
  id: number;
  time?: string;
  observable?: string;
  comment?: string;
  description?: string;
}

interface RangeRowInput {
  time: string;
  observable: string;
  description?: string;
}

export type ReadingOperation =
  | { op: 'update'; readings: ReadingChange[]; outOfBounds?: OutOfBounds }
  | (Selector & { op: 'shift'; by: string; outOfBounds?: OutOfBounds })
  | (Selector & { op: 'rename'; observable: string; to: string })
  | (Selector & { op: 'delete' })
  | (Selector & { op: 'deduplicate' })
  | {
      op: 'replaceRange';
      category: string;
      from: string;
      to: string;
      readings: RangeRowInput[];
      outOfBounds?: OutOfBounds;
    };

export interface EditReadingsInput {
  chronicleId: string;
  operations: ReadingOperation[];
  timeZone?: string;
  requestId?: string;
  dryRun?: boolean;
  confirmationTicket?: string;
}

const TOOL = 'edit_readings';

type Report = Record<string, unknown>;

export async function editReadings(
  ctx: McpCallContext,
  input: EditReadingsInput,
  deps: Pick<McpToolDeps, 'write'>,
): Promise<WriteAnswer> {
  const { chronicleId, operations, timeZone, requestId, dryRun } = input;
  assertReadingsPerCall(
    operations.reduce(
      (sum, operation) =>
        sum +
        ('readings' in operation ? operation.readings.length : 0) +
        ('ids' in operation ? operation.ids?.length ?? 0 : 0),
      0,
    ),
  );
  let summary = '';
  const outcome = await deps.write.writer.modify(
    ctx,
    {
      tool: TOOL,
      chronicleId: parseChronicleId(ctx.door, chronicleId),
      requestId,
      input,
      dryRun,
      summary: () => summary,
    },
    async (manager, before) => {
      const edit = new ReadingsEdit(ctx, before, input);
      const { draft, report } = edit.run();
      summary = edit.sentences.join('; ');
      const changes = changesOf(before, {
        readings: draft.rows,
        meta: edit.metaChange(),
      });
      const announced = await guardEmptying(manager, ctx, deps, {
        tool: TOOL,
        before,
        after: { protocol: before.protocol, readings: [...draft.rows] },
        operation: { operations, timeZone },
        ticket: input.confirmationTicket,
        dryRun,
      });
      await saveChanges(manager, before, changes);
      return { ...report, warnings: [...announced, ...report.warnings] };
    },
  );
  return answer(ctx.door, outcome, dryRun);
}

/** Une heure écrite dans l'envoi : son fuseau doit être connu. */
const usesTimes = (operation: ReadingOperation): boolean => {
  if (operation.op === 'replaceRange') return true;
  if (operation.op === 'update') {
    return operation.readings.some(({ time }) => time !== undefined);
  }
  const { from, to } = operation.select ?? {};
  return (
    from !== undefined ||
    to !== undefined ||
    (operation.op === 'shift' && /d\s*$/i.test(operation.by))
  );
};

class ReadingsEdit {
  readonly draft: ReadingsDraft;
  /** Ce que chaque opération a fait, pour l'historique. */
  readonly sentences: string[] = [];

  private readonly problems = new Problems();
  private readonly warnings: string[] = [];
  private readonly protocol: ProtocolDraft;
  private readonly annotations: AnnotationsDraft;
  private readonly shown: Clock;
  /** Null : le fuseau manque, ce défaut est déjà noté. */
  private readonly clock: Clock | null;
  private readonly storedTimeZone?: string;
  private readonly read: InstantReader | null;

  constructor(
    ctx: McpCallContext,
    private readonly before: LoadedChronicle,
    private readonly input: EditReadingsInput,
  ) {
    const view = toView(ctx, before);
    assertProtocolReadable(view);
    const timed =
      input.timeZone !== undefined || input.operations.some(usesTimes);
    const { clock, stored } = timed
      ? clockFor(ctx, view, input.timeZone, this.problems, this.warnings)
      : { clock: view.clock, stored: undefined };
    this.clock = clock;
    this.shown = clock ?? view.clock;
    this.storedTimeZone = stored;
    this.read = clock && instantReader(clock);
    this.draft = new ReadingsDraft(before);
    this.protocol = new ProtocolDraft(view.items, before.meta);
    this.annotations = new AnnotationsDraft(before, this.protocol.items);
  }

  run() {
    const { draft, protocol, warnings, shown } = this;
    const operations = this.input.operations.map((operation, index) => {
      const at = `operations[${index}]`;
      const done = this.apply(operation, at);
      return { op: operation.op, ...done };
    });
    this.problems.throwIfAny();
    warnings.push(...draft.review(protocol, shown));
    warnings.push(...draft.nowCountedWarning());
    warnings.push(
      ...reviewSpan(
        this.before.chronicleType,
        shown,
        new ReadingsDraft(this.before).session().bounds,
        draft.session().bounds,
        draft.rows.map(msOf),
      ),
      ...reviewPauses(
        this.before.meta,
        draft.rows.map((row) => ({ ...row, sent: draft.touched.has(row.id) })),
      ),
    );
    const annotationsMoved = this.annotations.changed();
    const excludedFromAnalysis = draft.describeExcluded();
    return {
      draft,
      report: {
        name: this.before.name,
        ...describeClock(shown),
        operations,
        readings: draft.tally(protocol),
        session: describeSession(draft.session(), shown),
        ...(annotationsMoved && { annotationsMoved }),
        excludedFromAnalysis,
        warnings: [...new Set(warnings)],
      },
    };
  }

  metaChange(): Record<string, unknown> {
    return {
      ...this.annotations.metaChange(),
      ...(this.storedTimeZone && { timeZone: this.storedTimeZone }),
    };
  }

  private apply(operation: ReadingOperation, at: string): Report | undefined {
    switch (operation.op) {
      case 'update':
        return this.update(operation, at);
      case 'shift':
        return this.shift(operation, at);
      case 'rename':
        return this.rename(operation, at);
      case 'delete':
        return this.remove(operation, at);
      case 'deduplicate':
        return this.deduplicate(operation, at);
      case 'replaceRange':
        return this.replaceRange(operation, at);
    }
  }

  private update(
    { readings, outOfBounds }: ReadingOperation & { op: 'update' },
    at: string,
  ): Report | undefined {
    const { draft, problems } = this;
    const field = `${at}.readings`;
    const ids = readings.map(({ id }) => id);
    const seen = new Set<number>();
    const repeated = ids.flatMap((id, index) =>
      seen.has(id) ? [index] : (seen.add(id), []),
    );
    if (repeated.length) {
      problems.add({
        field,
        code: 'DUPLICATE_ID',
        message: `${field}: reading ${
          ids[repeated[0]]
        } is listed more than once. Put all its changes in one entry.`,
        rows: repeated.slice(0, MAX_ROWS),
      });
    }
    const found = findReadings(draft, ids, field, problems);
    const nameOf = this.nameReader();
    const texts = new Map<
      number,
      Partial<Pick<SnapshotReading, 'name' | 'description'>>
    >();
    const times = new Map<number, number>();
    readings.forEach((change, index) => {
      const row = `${field}[${index}]`;
      const { id, time, observable, comment, description } = change;
      if ([time, observable, comment, description].every((v) => v == null)) {
        problems.add({
          field: row,
          code: 'NOTHING_TO_CHANGE',
          message: `${row}: send what to change: "time", "observable", "comment" or "description".`,
        });
        return;
      }
      if (observable !== undefined && comment !== undefined) {
        problems.add({
          field: row,
          code: 'INVALID_READING',
          message: `${row}: send either "observable" or "comment", not both.`,
        });
        return;
      }
      const name =
        observable !== undefined
          ? nameOf(observable, `${row}.observable`)
          : comment !== undefined
          ? commentName({ time: '', comment }, row, problems)
          : undefined;
      const text = {
        ...(name && { name }),
        ...(description !== undefined && {
          description: checkDescription(
            description,
            `${row}.description`,
            problems,
          ),
        }),
      };
      if (Object.keys(text).length) texts.set(id, text);
      if (time !== undefined && this.read) {
        const read = this.read;
        const ms = problems.try(`${row}.time`, () => read(time, `${row}.time`));
        if (ms !== undefined) times.set(id, ms);
      }
    });
    if (!found) return undefined;

    this.changeTexts(texts);
    // Relus : leurs textes viennent peut-être de changer.
    const now = new Map(draft.rows.map((row) => [row.id, row]));
    const moving = ids.flatMap((id): Placement[] => {
      const row = now.get(id) as SnapshotReading;
      const ms = times.get(id);
      return ms === undefined || ms === msOf(row)
        ? []
        : [{ ...toPlacement(row), ms }];
    });
    // Le rang dans l'envoi, pour désigner la bonne ligne en cas de refus.
    const ranks = moving.map(({ id }) => ids.indexOf(id as number));
    const start = draft.rows;
    this.move(
      moving,
      outOfBounds !== 'error',
      (excluded) =>
        problems.add({
          field: `${field}[${ranks[excluded[0]]}].time`,
          code: 'OUTSIDE_SESSION',
          message: `${field}: ${count(
            excluded.length,
            'of these new times is',
            'of these new times are',
          )} outside the session${this.sessionText()}, so the graph and the statistics would ignore these readings. Check the times, or send "outOfBounds": "extend" to move the start or the end.`,
          rows: excluded.map((index) => ranks[index]).slice(0, MAX_ROWS),
        }),
      field,
    );
    const changed = draft.rows.filter((row) => {
      const old = found.get(row.id);
      return (
        old &&
        (old.name !== row.name ||
          old.description !== row.description ||
          msOf(old) !== msOf(row))
      );
    }).length;
    const passed = draft.passed(
      start,
      new Set(moving.map(({ id }) => id as number)),
    );
    this.sentences.push(`Changed ${count(changed, 'reading')}`);
    return {
      changed,
      ...(changed < ids.length && { alreadyAsSent: ids.length - changed }),
      ...(passed && { nowInAnotherOrder: passed }),
    };
  }

  private shift(
    operation: ReadingOperation & { op: 'shift' },
    at: string,
  ): Report | undefined {
    const { draft, problems, clock, shown } = this;
    const by = problems.try(`${at}.by`, () =>
      parseShift(operation.by, `${at}.by`),
    );
    const rows = this.select(operation, at);
    if (!rows || !by || !clock) return undefined;
    const move = shifter(by, clock);
    const placements = rows.map((row) => ({
      ...toPlacement(row),
      ms: move(msOf(row)),
    }));
    const lost = placements.findIndex(({ ms }) => !isStorable(ms, clock));
    if (lost >= 0) {
      problems.add({
        field: `${at}.by`,
        code: 'OUT_OF_RANGE',
        message:
          clock.mode === 'chronometer'
            ? `${at}.by: this shift would put the reading at ${formatTime(
                msOf(rows[lost]),
                shown,
              )} before 00:00:00, the origin of the elapsed times. Send a smaller shift.`
            : `${at}.by: this shift leaves the years ActoGraph can store (1 to 9998). Check it.`,
      });
      return undefined;
    }
    if ('days' in by && clock.mode === 'calendar') {
      this.warnSkippedHour(rows, placements, clock);
    }
    // Un relevé déjà hors séance y reste : le décaler ne doit pas la déplacer.
    const counted = draft.counted('now');
    const start = draft.rows;
    const bounds = JSON.stringify(draft.session().bounds);
    const placed = this.move(
      placements,
      operation.outOfBounds === 'error'
        ? false
        : ({ id }) => counted.has(id as number),
      (excluded) => {
        const newly = excluded.filter((index) => counted.has(rows[index].id));
        if (!newly.length) return false;
        problems.add({
          field: `${at}.by`,
          code: 'OUTSIDE_SESSION',
          message: `${at}: ${count(
            newly.length,
            'reading',
          )} would leave the session${this.sessionText()}, so the graph and the statistics would ignore them. Send a smaller shift, or "outOfBounds": "extend" to move the start or the end.`,
        });
        return true;
      },
      at,
    );
    if (!placed) return undefined;
    const passed = draft.passed(start, new Set(rows.map(({ id }) => id)));
    if (passed) {
      this.warnings.push(
        `${count(
          passed,
          'shifted reading',
        )} went past readings that were not shifted, so their order changed. Check that the selection is the right one.`,
      );
    }
    if (
      JSON.stringify(draft.session().bounds) === bounds &&
      rows.length === draft.data().length
    ) {
      this.warnings.push(
        'All the readings were shifted, but the start and the end of the session kept their times: the first and last states may now be longer or shorter. Tell the user, who can move the start and the end in ActoGraph.',
      );
    }
    this.sentences.push(
      `Shifted ${count(rows.length, 'reading')} by ${operation.by.trim()}`,
    );
    return { shifted: rows.length, by: operation.by.trim() };
  }

  /** « +1d » garde l'heure de la montre, sauf si elle n'existe pas ce jour-là. */
  private warnSkippedHour(
    rows: readonly SnapshotReading[],
    placements: readonly Placement[],
    clock: Clock,
  ): void {
    const time = (ms: number) => formatTime(ms, clock).slice(11);
    const changed = placements.flatMap(({ ms }, index) => {
      const from = msOf(rows[index]);
      return time(from) === time(ms)
        ? []
        : [`${formatTime(from, clock)} became ${formatTime(ms, clock)}`];
    });
    if (!changed.length) return;
    this.warnings.push(
      `${count(
        changed.length,
        'shifted reading',
      )} could not keep the clock time, which does not exist on the new date because the clocks go forward: ${changed
        .slice(0, 3)
        .join(', ')}${
        changed.length > 3 ? ` and ${changed.length - 3} more` : ''
      }.`,
    );
  }

  private rename(
    operation: ReadingOperation & { op: 'rename' },
    at: string,
  ): Report | undefined {
    const { draft, protocol, problems } = this;
    const from = findReadingName(
      draft,
      protocol,
      operation.observable,
      `${at}.observable`,
      problems,
    );
    const to = findObservable(protocol, operation.to, `${at}.to`, problems);
    const selected = selectReadings(
      draft,
      protocol,
      operation,
      this.clock,
      at,
      problems,
      true,
    );
    if (from === undefined || !to || !selected) return undefined;
    if (from === to.name) {
      problems.add({
        field: `${at}.to`,
        code: 'NOTHING_TO_CHANGE',
        message: `${at}.to: ${quote(from)} is already this observable.`,
      });
      return undefined;
    }
    const rows = selected.filter(({ name }) => name === from);
    if (!rows.length) {
      this.nothing(at, `no reading of ${quote(from)} matches`);
      return undefined;
    }
    this.changeTexts(new Map(rows.map(({ id }) => [id, { name: to.name }])));
    const origin = protocol.observables().find(({ name }) => name === from);
    if (origin && origin.category !== to.category) {
      this.warnings.push(
        `${quote(from)} belongs to ${quote(origin.category.name)} and ${quote(
          to.name,
        )} to ${quote(
          to.category.name,
        )}: the durations of both categories change.`,
      );
    }
    this.sentences.push(
      `Renamed ${count(rows.length, 'reading')} of ${quote(from)} to ${quote(
        to.name,
      )}`,
    );
    return { renamed: rows.length, observable: from, to: to.name };
  }

  private remove(
    operation: ReadingOperation & { op: 'delete' },
    at: string,
  ): Report | undefined {
    const rows = this.select(operation, at);
    if (!rows) return undefined;
    const known = this.categories();
    this.draft.remove(new Set(rows.map(({ id }) => id)));
    if (rows.some(({ name }) => isState(known.get(name ?? '')))) {
      this.warnings.push(
        'Readings of a state category were removed: the state before each of them now lasts until the next reading of the category. To replace a period instead, use "replaceRange".',
      );
    }
    this.sentences.push(`Deleted ${count(rows.length, 'reading')}`);
    return { deleted: rows.length };
  }

  /**
   * Même instant, même observable : le premier reste. Dans une catégorie
   * d'états, un autre état placé entre les deux au même instant change le
   * dernier, donc la durée : ce ne sont alors pas des doublons.
   */
  private deduplicate(
    operation: ReadingOperation & { op: 'deduplicate' },
    at: string,
  ): Report | undefined {
    const { draft, protocol, problems } = this;
    const selected = selectReadings(
      draft,
      protocol,
      operation,
      this.clock,
      at,
      problems,
      true,
    );
    if (!selected) return undefined;
    const candidates = new Set(selected.map(({ id }) => id));
    const known = this.categories();
    const kept = new Map<string, SnapshotReading>();
    const states = new Map<string, string | null>();
    const notes = new Map<number, string | null>();
    const removed = new Set<number>();
    let different = 0;
    for (const row of draft.data()) {
      const ms = msOf(row);
      const key = readingKey(ms, row.name);
      const observable = known.get(row.name ?? '');
      if (observable && isState(observable)) {
        const slot = `${ms} ${observable.category.id}`;
        if (states.has(slot) && states.get(slot) !== row.name) kept.delete(key);
        states.set(slot, row.name);
      }
      const first = kept.get(key);
      if (!first) {
        kept.set(key, row);
        continue;
      }
      if (!candidates.has(row.id)) continue;
      const note = notes.get(first.id) ?? first.description;
      if (row.description && note && row.description !== note) {
        different += 1;
        continue;
      }
      if (row.description && !note) notes.set(first.id, row.description);
      removed.add(row.id);
    }
    draft.edit(
      new Map([...notes].map(([id, description]) => [id, { description }])),
    );
    draft.remove(removed);
    if (different) {
      this.warnings.push(
        `${count(
          different,
          'duplicate was',
          'duplicates were',
        )} kept, because the notes ("description") differ. Ask the user which one to keep.`,
      );
    }
    this.sentences.push(`Removed ${count(removed.size, 'duplicate')}`);
    return {
      removed: removed.size,
      ...(different && { keptWithDifferentNotes: different }),
    };
  }

  private replaceRange(
    operation: ReadingOperation & { op: 'replaceRange' },
    at: string,
  ): Report | undefined {
    const { draft, protocol, problems, clock, read } = this;
    const category = findCategory(
      protocol,
      operation.category,
      `${at}.category`,
      problems,
    );
    const bound = (side: 'from' | 'to') =>
      clock
        ? problems.try(`${at}.${side}`, () => {
            const text = operation[side];
            const ms = parsePeriodBound(text, clock, side).getTime();
            // Une date seule va jusqu'à la fin du jour ; la borne, elle, est exclue.
            return side === 'to' && /^\s*\d{4}-\d{2}-\d{2}\s*$/.test(text)
              ? ms + 1
              : ms;
          })
        : undefined;
    const fromMs = bound('from');
    const toMs = bound('to');
    if (category && (category.action ?? 'continuous') !== 'continuous') {
      problems.add({
        field: `${at}.category`,
        code: 'NOT_A_STATE_CATEGORY',
        message: `${at}.category: ${quote(
          category.name,
        )} holds events, which have no duration. Use "delete" with this category and period, then add_readings.`,
      });
      return undefined;
    }
    const nameOf = this.nameReader(category);
    const rows = operation.readings.flatMap((row, index): RangeRow[] => {
      const field = `${at}.readings[${index}]`;
      const name = nameOf(row.observable, `${field}.observable`);
      const description = checkDescription(
        row.description,
        `${field}.description`,
        problems,
      );
      const ms =
        read &&
        problems.try(`${field}.time`, () => read(row.time, `${field}.time`));
      if (ms === undefined || ms === null) return [];
      if (
        fromMs !== undefined &&
        toMs !== undefined &&
        (ms < fromMs || ms >= toMs)
      ) {
        problems.add({
          field: `${field}.time`,
          code: 'OUTSIDE_RANGE',
          message: `${field}.time: ${quote(
            row.time,
          )} is not in the replaced period ("from" included, "to" excluded).`,
        });
        return [];
      }
      return name ? [{ ms, name, description }] : [];
    });
    if (!category || fromMs === undefined || toMs === undefined) {
      return undefined;
    }
    if (fromMs >= toMs) {
      problems.add({
        field: `${at}.from`,
        code: 'INVALID_PERIOD',
        message: `${at}: "from" must be before "to".`,
      });
      return undefined;
    }
    const plan = planReplacement(
      this.before,
      draft.rows,
      protocol.items,
      category,
      { fromMs, toMs },
      rows,
    );
    if (typeof plan === 'string') {
      problems.add({
        field: at,
        code:
          plan === 'crosses-stop' ? 'CROSSES_SESSION_END' : 'INVALID_PERIOD',
        message: `${at}: ${
          rangeRefusals[plan] ?? 'this period cannot be replaced.'
        }`,
      });
      return undefined;
    }
    const start = draft.rows;
    draft.remove(plan.removed);
    const placed = this.move(
      plan.placed.map(({ id, ms, name, description }) => ({
        id,
        ms,
        name,
        description,
      })),
      operation.outOfBounds === 'error'
        ? false
        : ({ id, ms }) => id === undefined && ms >= fromMs && ms < toMs,
      (excluded) => {
        const wrong = excluded.filter((index) => plan.placed[index].sent);
        if (!wrong.length || operation.outOfBounds !== 'error') return false;
        problems.add({
          field: at,
          code: 'OUTSIDE_SESSION',
          message: `${at}: ${count(
            wrong.length,
            'of these readings is',
            'of these readings are',
          )} outside the session${this.sessionText()}. Check the times, or send "outOfBounds": "extend" to move the start or the end.`,
        });
        return true;
      },
      at,
    );
    if (!placed) return undefined;
    if (plan.openEnd) {
      this.warnings.push(
        `No state of ${quote(category.name)} was active at ${formatTime(
          toMs,
          this.shown,
        )}, and this category has no end marker: the last state sent lasts until the next one, or until the end of the session.`,
      );
    }
    const left = new Set(draft.rows.map(({ id }) => id));
    const removed = start.filter(({ id }) => !left.has(id)).length;
    const resumed = plan.placed.filter(({ sent }) => !sent);
    this.sentences.push(
      `Replaced ${count(removed, 'reading')} of ${quote(category.name)} by ${
        rows.length
      }`,
    );
    return {
      category: category.name,
      removed,
      added: rows.length,
      // L'état qui était en cours à la fin de la période, relevé pour y reprendre.
      ...(resumed.length && {
        resumed: resumed.map(({ name, ms }) => ({
          observable: name,
          at: formatTime(ms, this.shown),
        })),
      }),
    };
  }

  /** Relevés visés ; une sélection vide est un défaut, dit avec les autres. */
  private select(
    selector: Selector,
    at: string,
  ): SnapshotReading[] | undefined {
    const rows = selectReadings(
      this.draft,
      this.protocol,
      selector,
      this.clock,
      at,
      this.problems,
    );
    if (rows?.length === 0) {
      this.nothing(at, 'no reading matches');
      return undefined;
    }
    return rows;
  }

  private nothing(at: string, what: string): void {
    this.problems.add({
      field: at,
      code: 'NOTHING_SELECTED',
      message: `${at}: ${what}. Check the period, the names and the ids with get_readings, or remove this operation.`,
    });
  }

  private categories(): Map<string, KnownObservable> {
    return new Map(
      this.protocol.observables().map((known) => [known.name, known]),
    );
  }

  /** Noms d'un lot de lignes, lus sans comparer chacun à tout le protocole. */
  private nameReader(category?: { id: string }) {
    const { protocol, problems } = this;
    const known = protocol
      .observables()
      .filter((other) => !category || other.category.id === category.id);
    const index = new NameIndex(known.map(({ name }) => name));
    let failures = 0;
    return (sent: string, field: string): string | undefined => {
      const match = index.find(sent);
      if (match.kind === 'found') return match.name;
      failures += 1;
      // Au-delà, plus aucun défaut n'est montré : inutile de chercher mieux.
      const other =
        failures > MAX_ROWS
          ? undefined
          : findObservable(protocol, sent, field, problems);
      // Un identifiant d'observable convient aussi.
      if (other && (!category || other.category.id === category.id)) {
        return other.name;
      }
      if (failures > MAX_ROWS || other) {
        problems.add({
          field,
          code: 'UNKNOWN_OBSERVABLE',
          message: other
            ? `${field}: ${quote(other.name)} is in ${quote(
                other.category.name,
              )}, not in the replaced category.`
            : `${field}: ${quote(sent)} is not an expected observable.`,
        });
      }
      return undefined;
    };
  }

  private changeTexts(
    texts: ReadonlyMap<
      number,
      Partial<Pick<SnapshotReading, 'name' | 'description'>>
    >,
  ): void {
    const renamed = new Map(
      [...texts].flatMap(([id, { name }]) =>
        name ? [[id, name]] : [],
      ) as Array<[number, string]>,
    );
    this.annotations.followRenames(this.draft.rows, renamed, this.protocol);
    this.draft.edit(texts);
  }

  /**
   * Met des relevés à leur nouvel instant. `refuse` reçoit ceux que l'analyse
   * ignorerait, et rend `false` pour les accepter quand même.
   */
  private move(
    placements: readonly Placement[],
    extend: boolean | ((placement: Placement) => boolean),
    refuse: (excluded: number[]) => boolean | void,
    at: string,
  ): boolean {
    const rows = new Map(this.draft.rows.map((row) => [row.id, row]));
    const moves = placements.flatMap(({ id, ms }): RowMove[] => {
      const row = id === undefined ? undefined : rows.get(id);
      return row ? [{ row, toMs: ms }] : [];
    });
    const placed = this.draft.place(placements, extend, (plan) => {
      if (plan.excluded.length && refuse(plan.excluded) !== false) return false;
      if (!plan.noLongerCounted) return true;
      this.problems.add({
        field: at,
        code: 'SESSION_INCONSISTENT',
        message: `${at}: the start and end readings of this chronicle are in an unusual order: moving them would remove ${plan.noLongerCounted} other readings from the graph and the statistics. Send "outOfBounds": "error" with times inside the session, or tell the user to correct the start and the end in ActoGraph.`,
      });
      return false;
    });
    if (placed) this.annotations.followMoves(moves, this.protocol);
    return placed;
  }

  private sessionText(): string {
    const { bounds } = this.draft.session();
    if (!bounds) return '';
    const [start, end] = [bounds.startMs, bounds.endMs].map((ms) =>
      formatTime(ms, this.shown),
    );
    return ` (${start} to ${end}, ${formatDuration(
      bounds.endMs - bounds.startMs,
    )})`;
  }
}

const rangeRefusals: Partial<Record<RangeEditErrorCode | 'empty', string>> = {
  empty: 'this category has no observable yet. Add one with edit_protocol.',
  'crosses-stop':
    'this period goes past the end of a session. Send one "replaceRange" per session, each ending at most at its end, or use add_readings to go further.',
};

const isState = (known: KnownObservable | undefined): boolean =>
  !!known &&
  (known.category.action ?? 'continuous') === 'continuous' &&
  !isStateEndObservable(known.item);

const toPlacement = (row: SnapshotReading): Placement => ({
  id: row.id,
  ms: msOf(row),
  name: row.name ?? '',
  description: row.description,
  tempId: row.tempId,
});
