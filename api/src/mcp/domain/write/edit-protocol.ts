/**
 * Modifie le protocole d'une chronique, et ses relevés avec lui : ils désignent
 * un observable par son nom, qui les perdrait s'ils ne suivaient pas. Les
 * identifiants ne changent jamais.
 */
import {
  buildStateEndObservableName,
  DisplayModeEnum,
  getStateEndObservable,
  hasExplicitStateEnd,
  isContinuousCategory,
  isStateEndObservable,
  OBSERVATION_META_KEYS,
  ProtocolItemActionEnum,
  syncCategoryGroups,
  type IProtocolItem,
} from '@actograph/core';
import { parseChronicleId } from '../../contracts/ids';
import type { McpCallContext, McpToolDeps } from '../../contracts/tool';
import {
  assertProtocolReadable,
  ChronicleView,
  toView,
} from '../read/chronicle-view';
import { quote } from '../read/names';
import { AnnotationsDraft } from './annotations-draft';
import { count } from './confirmations';
import { applyDisplay, clearSupport, DisplayInput } from './display-settings';
import { Problem, Problems } from './problems';
import {
  addCheckedCategory,
  addCheckedObservable,
  CategoryKind,
  checkCategoryName,
  checkObservableName,
  findCategory,
  findObservable,
  KnownObservable,
  MAX_CATEGORIES,
  ObservableInput,
  ProtocolDraft,
} from './protocol-draft';
import { DeclaredBasis, readProtocolBasis } from './protocol-basis';
import { ReadingsDraft } from './readings-draft';
import { changesOf, guardEmptying, saveChanges } from './save-changes';
import type { LoadedChronicle } from './snapshot-codec';
import { answer, WriteAnswer } from './write-report';

/** Une catégorie ou un observable, par son nom ou son identifiant. */
interface Target {
  category?: string;
  observable?: string;
}

export type ProtocolOperation =
  | {
      op: 'addCategory';
      name: string;
      kind: CategoryKind;
      description?: string;
      observables?: Array<string | ObservableInput>;
      position?: number;
    }
  | (ObservableInput & {
      op: 'addObservable';
      category: string;
      position?: number;
    })
  | (Target & { op: 'rename'; to: string })
  | (Target & { op: 'move'; position?: number; toCategory?: string })
  | (Target & {
      op: 'remove';
      readings?: 'refuse' | 'delete' | 'reassign';
      reassignTo?: string;
    })
  | (Target & DisplayInput & { op: 'setDisplay' })
  | { op: 'setKind'; category: string; kind: CategoryKind };

type Operation<Name> = Extract<ProtocolOperation, { op: Name }>;

export interface EditProtocolInput {
  chronicleId: string;
  operations: ProtocolOperation[];
  protocolBasis?: object;
  requestId?: string;
  dryRun?: boolean;
  confirmationTicket?: string;
}

const TOOL = 'edit_protocol';

/** Aussi lue par l'outil, qui contrôle la forme des opérations avant tout. */
export const declaredBasis = ({
  operations,
  protocolBasis,
}: Pick<EditProtocolInput, 'operations' | 'protocolBasis'>): DeclaredBasis =>
  readProtocolBasis(
    operations.some((operation) => operation?.op === 'addCategory'),
    protocolBasis,
  );

type Report = Record<string, unknown>;

export async function editProtocol(
  ctx: McpCallContext,
  input: EditProtocolInput,
  deps: Pick<McpToolDeps, 'write'>,
): Promise<WriteAnswer> {
  const { chronicleId, operations, requestId, dryRun } = input;
  const declared = declaredBasis(input);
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
      protocolBasis: declared.basis,
    },
    async (manager, before) => {
      const edit = new ProtocolEdit(
        toView(ctx, before),
        before,
        declared.problems,
      );
      const report = edit.run(operations);
      summary = edit.sentences.join('; ');
      const { items } = edit.protocol;
      const readings = edit.draft.rows;
      const changes = changesOf(before, {
        items,
        readings,
        meta: edit.metaChange(),
        keepOriginals: edit.changesObservations,
      });
      const announced = await guardEmptying(manager, ctx, deps, {
        tool: TOOL,
        before,
        after: {
          protocol: { items: JSON.stringify(items) },
          readings: [...readings],
        },
        operation: { operations },
        ticket: input.confirmationTicket,
        dryRun,
      });
      await saveChanges(manager, before, changes);
      return { ...report, warnings: [...announced, ...report.warnings] };
    },
  );
  return answer(ctx.door, outcome, dryRun);
}

class ProtocolEdit {
  readonly protocol: ProtocolDraft;
  readonly draft: ReadingsDraft;
  readonly sentences: string[] = [];
  /**
   * Vrai si des relevés sont retirés ou changent d'observable. Un simple
   * renommage ne touche pas ce qui a été observé : comme dans l'application, il
   * ne crée pas la copie d'origine.
   */
  changesObservations = false;

  private readonly problems: Problems;
  private readonly warnings: string[] = [];
  private readonly annotations: AnnotationsDraft;

  constructor(
    private readonly view: ChronicleView,
    private readonly before: LoadedChronicle,
    known: readonly Problem[],
  ) {
    this.problems = new Problems(known);
    assertProtocolReadable(view);
    this.protocol = new ProtocolDraft(view.items, before.meta);
    this.draft = new ReadingsDraft(before);
    this.annotations = new AnnotationsDraft(before, this.protocol.items);
  }

  run(operations: readonly ProtocolOperation[]) {
    const { draft, protocol, warnings, view } = this;
    const done = operations.map((operation, index) => ({
      op: operation.op,
      ...this.apply(operation, `operations[${index}]`),
    }));
    this.problems.throwIfAny();
    this.annotations.reconcile(protocol);
    warnings.push(...draft.review(protocol, view.clock));
    const annotationsChanged = this.annotations.changed();
    return {
      name: this.before.name,
      operations: done,
      protocol: {
        categories: protocol.items.length,
        observables: protocol.observables().length,
        endMarkers: protocol.endMarkers(),
      },
      readings: draft.tally(protocol),
      ...(annotationsChanged && { annotationsChanged }),
      excludedFromAnalysis: draft.describeExcluded(),
      warnings: [...new Set(warnings)],
    };
  }

  metaChange(): Record<string, unknown> {
    const key = OBSERVATION_META_KEYS.categoryGroups;
    const groups = this.before.meta?.[key];
    const synced =
      Array.isArray(groups) && syncCategoryGroups(groups, this.protocol.items);
    return {
      ...this.annotations.metaChange(),
      ...(synced && synced.length !== groups.length && { [key]: synced }),
    };
  }

  private apply(operation: ProtocolOperation, at: string): Report | undefined {
    switch (operation.op) {
      case 'addCategory':
        return this.addCategory(operation, at);
      case 'addObservable':
        return this.addObservable(operation, at);
      case 'rename':
        return this.rename(operation, at);
      case 'move':
        return this.move(operation, at);
      case 'remove':
        return this.remove(operation, at);
      case 'setDisplay':
        return this.setDisplay(operation, at);
      case 'setKind':
        return this.setKind(operation, at);
    }
  }

  private addCategory(
    operation: Operation<'addCategory'>,
    at: string,
  ): Report | undefined {
    const { protocol, problems, warnings } = this;
    const { items } = protocol;
    if (items.length >= MAX_CATEGORIES) {
      problems.add({
        field: at,
        code: 'PROTOCOL_TOO_LARGE',
        message: `${at}: the protocol already has ${items.length} categories, the maximum is ${MAX_CATEGORIES}.`,
      });
      return undefined;
    }
    const category = addCheckedCategory(
      protocol,
      { ...operation, category: operation.name },
      at,
      'name',
      problems,
      warnings,
    );
    items.pop();
    const position = insert(items, category, operation.position);
    const observables = (category.children ?? []).map(({ name }) => name);
    for (const name of observables) this.warnOrphans(name);
    if (!operation.observables?.length) {
      warnings.push(
        `${quote(
          category.name,
        )} has no observable yet: nothing can be recorded in it. Add some with "addObservable".`,
      );
    }
    this.sentences.push(`Added the category ${quote(category.name)}`);
    return { category: category.name, observables, position };
  }

  private addObservable(
    operation: Operation<'addObservable'>,
    at: string,
  ): Report | undefined {
    const { protocol, problems, warnings } = this;
    const category = this.category(operation.category, at);
    if (
      !category ||
      !addCheckedObservable(
        protocol,
        category,
        { name: operation.name, description: operation.description },
        at,
        problems,
        warnings,
      )
    ) {
      return undefined;
    }
    const children = category.children as IProtocolItem[];
    const observable = children.pop() as IProtocolItem;
    const position = insert(children, observable, operation.position);
    this.warnOrphans(observable.name);
    this.sentences.push(
      `Added ${quote(observable.name)} to ${quote(category.name)}`,
    );
    return { category: category.name, observable: observable.name, position };
  }

  private rename(
    operation: Operation<'rename'>,
    at: string,
  ): Report | undefined {
    const target = this.target(operation, at);
    if (!target) return undefined;
    return 'item' in target
      ? this.renameObservable(target, operation.to, at)
      : this.renameCategory(target.category, operation.to, at);
  }

  private renameCategory(
    category: IProtocolItem,
    to: string,
    at: string,
  ): Report | undefined {
    const { protocol, problems } = this;
    const from = category.name;
    const name = checkCategoryName(
      protocol,
      to,
      `${at}.to`,
      problems,
      category,
    );
    if (!name || !this.changes(from, name, at)) return undefined;
    category.name = name;
    // L'observable réservé de fin suit sa catégorie, avec ses relevés.
    const end = getStateEndObservable(category);
    let readingsRenamed = 0;
    if (end) {
      const taken = protocol
        .observables()
        .filter(({ item }) => item !== end)
        .map((known) => known.name);
      const next = buildStateEndObservableName(name, taken);
      readingsRenamed = this.draft.rename(end.name, next);
      end.name = next;
    }
    this.sentences.push(
      `Renamed the category ${quote(from)} to ${quote(name)}`,
    );
    return {
      category: from,
      to: name,
      ...(end && { endMarker: end.name, readingsRenamed }),
    };
  }

  private renameObservable(
    known: KnownObservable,
    to: string,
    at: string,
  ): Report | undefined {
    const { protocol, problems, warnings } = this;
    const { item, category, name: from } = known;
    if (this.isEndMarker(item, at, 'is renamed with its category')) {
      return undefined;
    }
    const name = checkObservableName(
      protocol,
      category,
      to,
      `${at}.to`,
      problems,
      warnings,
      item,
    );
    if (!name || !this.changes(from, name, at)) return undefined;
    this.warnOrphans(name);
    item.name = name;
    const shared = this.isShared(from);
    const readingsRenamed = shared ? 0 : this.draft.rename(from, name);
    if (shared) {
      warnings.push(
        `Another category also has an observable named ${quote(
          from,
        )}, so its readings were not renamed: nothing says which category they belong to. Rename the right ones with edit_readings.`,
      );
    }
    this.sentences.push(
      `Renamed the observable ${quote(from)} to ${quote(name)} (${count(
        readingsRenamed,
        'reading',
      )})`,
    );
    return {
      category: category.name,
      observable: from,
      to: name,
      readingsRenamed,
    };
  }

  private move(
    { toCategory, position, ...operation }: Operation<'move'>,
    at: string,
  ): Report | undefined {
    const { protocol, problems } = this;
    const target = this.target(operation, at);
    if (!target) return undefined;
    if (position === undefined && toCategory === undefined) {
      problems.add({
        field: at,
        code: 'INVALID_MOVE',
        message: `${at}: send "position", or "toCategory" for an observable.`,
      });
      return undefined;
    }
    if (!('item' in target)) {
      if (toCategory !== undefined) {
        problems.add({
          field: `${at}.toCategory`,
          code: 'INVALID_MOVE',
          message: `${at}.toCategory: a category cannot be placed in another one. Send "position" to change its place.`,
        });
        return undefined;
      }
      const { category } = target;
      protocol.items.splice(protocol.items.indexOf(category), 1);
      const placed = insert(protocol.items, category, position);
      this.sentences.push(`Moved the category ${quote(category.name)}`);
      return { category: category.name, position: placed };
    }

    const { item, category: home, name } = target;
    if (this.isEndMarker(item, at, 'stays in its category')) return undefined;
    const destination =
      toCategory === undefined
        ? home
        : this.category(toCategory, at, 'toCategory');
    if (!destination) return undefined;
    if (isContinuousCategory(home) !== isContinuousCategory(destination)) {
      problems.add({
        field: `${at}.toCategory`,
        code: 'INVALID_MOVE',
        message: `${at}.toCategory: ${quote(home.name)} and ${quote(
          destination.name,
        )} are not of the same kind: a state has a duration, an event has none. Add a new observable there, then "remove" this one with "readings": "reassign".`,
      });
      return undefined;
    }
    const siblings = home.children as IProtocolItem[];
    siblings.splice(siblings.indexOf(item), 1);
    destination.children = destination.children ?? [];
    const placed = insert(destination.children, item, position);
    if (
      destination !== home &&
      this.draft.countOf(name) &&
      isContinuousCategory(home)
    ) {
      this.warnings.push(
        `${quote(name)} is now a state of ${quote(
          destination.name,
        )}: the durations of both categories change, because a state lasts until the next one of its category.`,
      );
    }
    this.sentences.push(`Moved the observable ${quote(name)}`);
    return { category: destination.name, observable: name, position: placed };
  }

  private remove(
    operation: Operation<'remove'>,
    at: string,
  ): Report | undefined {
    const { protocol, problems, draft, warnings } = this;
    const { readings: policy = 'refuse', reassignTo } = operation;
    const target = this.target(operation, at);
    if ((policy === 'reassign') !== (reassignTo !== undefined)) {
      problems.add({
        field: `${at}.reassignTo`,
        code: 'INVALID_INPUT',
        message: `${at}: "readings": "reassign" and "reassignTo" (the observable that takes the readings) go together. Send both or neither.`,
      });
      return undefined;
    }
    const heir =
      reassignTo === undefined
        ? undefined
        : findObservable(
            protocol,
            reassignTo,
            `${at}.reassignTo`,
            problems,
            true,
          );
    if (!target || (reassignTo !== undefined && !heir)) return undefined;
    const single = 'item' in target ? target : null;
    const { category } = target;
    if (
      single &&
      this.isEndMarker(single.item, at, 'is removed with its category')
    ) {
      return undefined;
    }
    const removed = single ? [single.item] : [...(category.children ?? [])];
    if (heir && removed.includes(heir.item)) {
      problems.add({
        field: `${at}.reassignTo`,
        code: 'INVALID_INPUT',
        message: `${at}.reassignTo: ${quote(
          heir.name,
        )} is being removed too. Choose another observable.`,
      });
      return undefined;
    }
    const label = single ? single.name : category.name;
    // Un nom qu'un autre observable porte aussi garde ses relevés valables.
    const orphaned = removed.filter(
      (item) =>
        !protocol
          .observables()
          .some(
            (other) =>
              other.name === item.name && !removed.includes(other.item),
          ),
    );
    const names = new Set(orphaned.map(({ name }) => name));
    const rows = draft.data().filter(({ name }) => names.has(name ?? ''));
    if (rows.length && policy === 'refuse') {
      problems.add({
        field: at,
        code: 'HAS_READINGS',
        message: `${at}: ${quote(label)} has ${count(
          rows.length,
          'reading',
        )}, which would no longer count. Ask the user, then send "readings": "delete" to remove them too, or "readings": "reassign" with "reassignTo" to give them to another observable.`,
      });
      return undefined;
    }
    if (heir) {
      const renamed = this.heirs(orphaned, heir, at);
      if (!renamed) return undefined;
      for (const { name } of orphaned) {
        draft.rename(name, renamed.get(name) as string);
      }
      this.annotations.repoint(new Set(removed.map(({ id }) => id)), heir.item);
      if (rows.length && heir.category !== category) {
        warnings.push(
          `The readings of ${quote(label)} now belong to ${quote(
            heir.category.name,
          )}: the durations of its states may change.`,
        );
      }
    } else {
      draft.remove(new Set(rows.map(({ id }) => id)));
      if (rows.length && single && isContinuousCategory(category)) {
        warnings.push(
          `The state before each removed reading of ${quote(
            label,
          )} now lasts until the next state of ${quote(category.name)}.`,
        );
      }
    }
    if (rows.length) this.changesObservations = true;

    if (single) {
      const children = category.children as IProtocolItem[];
      children.splice(children.indexOf(single.item), 1);
    } else {
      protocol.items.splice(protocol.items.indexOf(category), 1);
      clearSupport(protocol.items, category.id);
    }
    this.sentences.push(
      `Removed the ${single ? 'observable' : 'category'} ${quote(label)}${
        rows.length
          ? ` and ${heir ? 'reassigned' : 'deleted'} ${count(
              rows.length,
              'reading',
            )}`
          : ''
      }`,
    );
    return {
      category: category.name,
      ...(single && { observable: single.name }),
      ...(heir
        ? { readingsReassigned: rows.length, to: heir.name }
        : { readingsDeleted: rows.length }),
    };
  }

  /** Nouveau nom des relevés de chaque observable retiré. */
  private heirs(
    removed: readonly IProtocolItem[],
    heir: KnownObservable,
    at: string,
  ): Map<string, string> | undefined {
    const end = getStateEndObservable(heir.category);
    const result = new Map<string, string>();
    for (const item of removed) {
      // Une fin d'état reste une fin : elle ne devient pas un état.
      const isEnd = isStateEndObservable(item);
      if (isEnd && !end && this.draft.countOf(item.name)) {
        this.problems.add({
          field: `${at}.reassignTo`,
          code: 'HAS_READINGS',
          message: `${at}.reassignTo: ${quote(
            item.name,
          )} has readings that end a state, and ${quote(
            heir.category.name,
          )} has no end marker to take them. Delete them first with edit_readings, or choose an observable of a category that has one.`,
        });
        return undefined;
      }
      result.set(item.name, isEnd ? end?.name ?? '' : heir.name);
    }
    return result;
  }

  private setDisplay(
    operation: Operation<'setDisplay'>,
    at: string,
  ): Report | undefined {
    const target = this.target(operation, at);
    if (!target) return undefined;
    const single = 'item' in target ? target : null;
    if (single && this.isEndMarker(single.item, at, 'is never drawn')) {
      return undefined;
    }
    const set = applyDisplay(
      this.protocol,
      single ? single.item : target.category,
      !single,
      operation,
      at,
      this.problems,
      this.warnings,
    );
    if (!set) return undefined;
    this.sentences.push(
      `Changed the display of ${quote(
        single ? single.name : target.category.name,
      )}`,
    );
    return {
      category: target.category.name,
      ...(single && { observable: single.name }),
      set,
    };
  }

  private setKind(
    { category: wanted, kind }: Operation<'setKind'>,
    at: string,
  ): Report | undefined {
    const { draft, problems, warnings } = this;
    const category = this.category(wanted, at);
    if (!category) return undefined;
    const toState = kind === 'state';
    if (isContinuousCategory(category) === toState) {
      this.changes(kind, kind, at, 'kind');
      return undefined;
    }
    const end = getStateEndObservable(category);
    if (!toState && end) {
      const uses = draft.countOf(end.name);
      if (uses) {
        problems.add({
          field: at,
          code: 'HAS_READINGS',
          message: `${at}: ${quote(
            end.name,
          )} marks the end of states in ${count(
            uses,
            'reading',
          )}, and events have no end. Delete these readings first with edit_readings.`,
        });
        return undefined;
      }
      category.children = category.children?.filter((child) => child !== end);
    }
    category.action = toState
      ? ProtocolItemActionEnum.Continuous
      : ProtocolItemActionEnum.Discrete;
    if (hasExplicitStateEnd(category) && !toState) {
      category.meta = { ...category.meta, explicitEnd: false };
    }
    const preferences = category.graphPreferences;
    const lines = preferences?.displayMode === DisplayModeEnum.VerticalLine;
    // Arrière-plan et frise n'existent que pour des états, le trait vertical
    // que pour des événements.
    if (preferences && toState === lines) {
      category.graphPreferences = {
        ...preferences,
        displayMode: DisplayModeEnum.Normal,
        supportCategoryId: null,
        supportGroupName: null,
      };
    }
    const names = new Set((category.children ?? []).map(({ name }) => name));
    const affected = draft
      .data()
      .filter(({ name }) => names.has(name ?? '')).length;
    if (affected) {
      warnings.push(
        toState
          ? `${count(affected, 'reading')} of ${quote(
              category.name,
            )} now start a state that lasts until the next one of the category: its durations appear in the statistics.`
          : `${count(affected, 'reading')} of ${quote(
              category.name,
            )} are now events without duration: its durations are gone from the statistics.`,
      );
    }
    this.sentences.push(`Made ${quote(category.name)} a category of ${kind}s`);
    return { category: category.name, kind, readingsAffected: affected };
  }

  private category(
    wanted: string,
    at: string,
    field = 'category',
  ): IProtocolItem | undefined {
    return findCategory(this.protocol, wanted, `${at}.${field}`, this.problems);
  }

  /** Avec les deux, la catégorie dit où chercher l'observable. */
  private target(
    { category, observable }: Target,
    at: string,
  ): KnownObservable | { category: IProtocolItem } | undefined {
    const { protocol, problems } = this;
    if (category === undefined && observable === undefined) {
      problems.add({
        field: at,
        code: 'INVALID_INPUT',
        message: `${at}: say what to change, with "category" or "observable" (a name, or an id from get_chronicle).`,
      });
      return undefined;
    }
    const home =
      category === undefined ? undefined : this.category(category, at);
    if (category !== undefined && !home) return undefined;
    if (observable === undefined) return home && { category: home };
    const known = findObservable(
      protocol,
      observable,
      `${at}.observable`,
      problems,
      !home,
    );
    if (!known || !home || known.category === home) return known;
    const twin = protocol
      .observables()
      .find((other) => other.category === home && other.name === known.name);
    if (twin) return twin;
    problems.add({
      field: `${at}.observable`,
      code: 'UNKNOWN_OBSERVABLE',
      message: `${at}.observable: ${quote(known.name)} is in ${quote(
        known.category.name,
      )}, not in ${quote(home.name)}. Send the right category, or none.`,
    });
    return undefined;
  }

  private isEndMarker(item: IProtocolItem, at: string, what: string): boolean {
    if (!isStateEndObservable(item)) return false;
    this.problems.add({
      field: `${at}.observable`,
      code: 'RESERVED_OBSERVABLE',
      message: `${at}.observable: ${quote(
        item.name,
      )} is the end marker that ActoGraph manages. It ${what}.`,
    });
    return true;
  }

  private changes(from: string, to: string, at: string, field = 'to'): boolean {
    if (from !== to) return true;
    this.problems.add({
      field: `${at}.${field}`,
      code: 'NOTHING_TO_CHANGE',
      message: `${at}.${field}: it is already ${quote(
        to,
      )}. Remove this operation.`,
    });
    return false;
  }

  /** Vrai si un autre observable du protocole porte aussi ce nom. */
  private isShared(name: string): boolean {
    return this.protocol.observables().some((other) => other.name === name);
  }

  /** Des relevés sans observable portaient déjà ce nom : ils comptent désormais. */
  private warnOrphans(name: string): void {
    const waiting = this.draft.countOf(name);
    if (!waiting) return;
    this.warnings.push(
      `${count(waiting, 'reading')} already had the name ${quote(
        name,
      )} without being in the protocol: they now count in this category.`,
    );
  }
}

/** Place un élément au rang voulu, ou à la fin ; rend le rang obtenu. */
function insert(
  items: IProtocolItem[],
  item: IProtocolItem,
  position = items.length,
): number {
  const index = Math.min(position, items.length);
  items.splice(index, 0, item);
  return index;
}
