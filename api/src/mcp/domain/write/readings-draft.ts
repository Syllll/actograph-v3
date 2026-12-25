/**
 * Relevés d'une chronique en cours de modification, en mémoire. Les opérations
 * d'un appel s'y appliquent l'une après l'autre ; `save-changes.ts` n'écrit
 * ensuite que les différences. Un relevé qui n'existe pas encore porte un
 * identifiant négatif.
 */
import {
  getGraphDisplayScope,
  isStateEndObservable,
  ReadingTypeEnum,
} from '@actograph/core';
import type { SnapshotReading } from '../../contracts/snapshot';
import { toCoreReadings } from '../read/chronicle-view';
import { quote } from '../read/names';
import { Clock, formatTime } from '../read/times';
import { count } from './confirmations';
import { MAX_ROWS } from './problems';
import type { ProtocolDraft } from './protocol-draft';
import { readingKey } from './reading-rows';
import {
  MovedBound,
  planAddition,
  planClosing,
  SessionPlan,
  stored,
  TimedReading,
} from './session-plan';
import type { LoadedChronicle } from './snapshot-codec';

const { DATA, START, STOP } = ReadingTypeEnum;

export const msOf = ({ dateTime }: Pick<SnapshotReading, 'dateTime'>): number =>
  new Date(dateTime).getTime();
export const isData = ({ type }: Pick<SnapshotReading, 'type'>): boolean =>
  type === DATA;
export const isCommentRow = (row: SnapshotReading): boolean =>
  isData(row) && !!row.name?.startsWith('#');

/** Un relevé à placer ; sans `id`, il est créé. */
export type Placement = Omit<TimedReading, 'index'>;

export class ReadingsDraft {
  /** Dans l'ordre de l'application. */
  rows: readonly SnapshotReading[];

  /** Relevés touchés par l'appel, encore présents ou non. */
  readonly touched = new Set<number>();

  private readonly initial: readonly SnapshotReading[];
  private lastId = 0;

  constructor(private readonly chronicle: LoadedChronicle) {
    this.initial = chronicle.readings;
    this.rows = this.initial;
  }

  data(): SnapshotReading[] {
    return this.rows.filter(isData);
  }

  countOf(name: string): number {
    return this.rows.filter((row) => isData(row) && row.name === name).length;
  }

  remove(ids: ReadonlySet<number>): void {
    if (!ids.size) return;
    this.rows = this.rows.filter(({ id }) => !ids.has(id));
    for (const id of ids) this.touched.add(id);
  }

  /** Change des textes, sans déplacer de relevé. */
  edit(
    changes: ReadonlyMap<
      number,
      Partial<Pick<SnapshotReading, 'name' | 'description'>>
    >,
  ): void {
    if (!changes.size) return;
    this.rows = this.rows.map((row) => {
      const change = changes.get(row.id);
      if (!change) return row;
      this.touched.add(row.id);
      return { ...row, ...change };
    });
  }

  /** Renomme tous les relevés d'un observable ; rend leur nombre. */
  rename(from: string, to: string): number {
    const changes = new Map(
      this.rows
        .filter((row) => isData(row) && row.name === from)
        .map(({ id }) => [id, { name: to }]),
    );
    this.edit(changes);
    return changes.size;
  }

  /**
   * Place des relevés à leur instant, nouveaux ou déjà là, après ceux qui s'y
   * trouvent. Rien ne change si le résultat est refusé par `accept`.
   */
  place(
    placements: readonly Placement[],
    extend: boolean | ((placement: Placement) => boolean),
    accept: (plan: SessionPlan) => boolean,
  ): boolean {
    if (!placements.length) return true;
    const plan = planAddition(
      { meta: this.chronicle.meta, readings: this.rows as SnapshotReading[] },
      placements.map((placement, index) => ({ ...placement, index })),
      extend,
    );
    if (!accept(plan)) return false;
    this.adopt(plan);
    for (const { id } of placements) {
      if (id !== undefined) this.touched.add(id);
    }
    return true;
  }

  close(endMs: number): void {
    this.adopt(planClosing(this.rows, endMs));
  }

  private adopt({ rows }: SessionPlan): void {
    this.rows = rows.map((row) => {
      if (row.id !== undefined) return { id: row.id, ...stored(row) };
      this.lastId -= 1;
      if (row.type === DATA) this.touched.add(this.lastId);
      return { id: this.lastId, ...stored(row) };
    });
  }

  /** Bornes de la séance, et celles qui ont bougé ou sont nouvelles. */
  session(): Pick<SessionPlan, 'bounds' | 'moved'> {
    const before = new Map(this.initial.map((row) => [row.id, row]));
    const moved = this.rows.flatMap((row): MovedBound[] => {
      if (row.type !== START && row.type !== STOP) return [];
      const origin = before.get(row.id);
      const toMs = msOf(row);
      const fromMs = origin ? msOf(origin) : null;
      return fromMs === toMs
        ? []
        : [{ bound: row.type === START ? 'start' : 'end', fromMs, toMs }];
    });
    return { bounds: this.scope(this.rows).bounds, moved };
  }

  /** Identifiants des relevés que le graphe et les statistiques prennent. */
  counted(which: 'before' | 'now'): Set<number> {
    const rows = which === 'now' ? this.rows : this.initial;
    return new Set(this.scope(rows).scopedReadings.map(({ id }) => id ?? 0));
  }

  private scope(rows: readonly SnapshotReading[]) {
    return getGraphDisplayScope(
      toCoreReadings({
        ...this.chronicle,
        readings: rows as SnapshotReading[],
      }),
    );
  }

  /** Relevés touchés que l'analyse ignore. */
  describeExcluded() {
    const counted = this.counted('now');
    const ids = this.rows
      .filter((row) => this.touched.has(row.id) && isData(row))
      .map(({ id }) => id)
      .filter((id) => !counted.has(id));
    const known = ids.filter((id) => id > 0);
    return {
      count: ids.length,
      ...(ids.length && {
        readingIds: known.slice(0, MAX_ROWS),
        note: 'These changed readings are outside the session: they appear neither in the graph nor in the statistics. Tell the user, or undo and correct the times.',
      }),
    };
  }

  /** Nombre de relevés de chaque observable dont ce nombre a changé. */
  tally(protocol: ProtocolDraft) {
    const categories = new Map(
      protocol.observables().map(({ name, category }) => [name, category.name]),
    );
    const counts = new Map<string, { before: number; after: number }>();
    const add = (rows: readonly SnapshotReading[], key: 'before' | 'after') => {
      for (const row of rows) {
        if (!isData(row)) continue;
        const name = isCommentRow(row) ? '#' : row.name ?? '';
        const entry = counts.get(name) ?? { before: 0, after: 0 };
        entry[key] += 1;
        counts.set(name, entry);
      }
    };
    add(this.initial, 'before');
    add(this.rows, 'after');
    const total = [...counts.values()].reduce(
      (sum, { before, after }) => ({
        before: sum.before + before,
        after: sum.after + after,
      }),
      { before: 0, after: 0 },
    );
    const changed = [...counts]
      .filter(([name, { before, after }]) => name !== '#' && before !== after)
      .map(([observable, entry]) => ({
        category: categories.get(observable) ?? null,
        observable,
        ...entry,
      }));
    return {
      ...total,
      byObservable: changed.slice(0, 100),
      ...(changed.length > 100 && { otherObservables: changed.length - 100 }),
    };
  }

  /** Ce qui est accepté mais mérite d'être relu. */
  review(protocol: ProtocolDraft, clock: Clock): string[] {
    const categories = new Map(
      protocol.observables().map((known) => [known.name, known]),
    );
    const seen = new Map<string, boolean>();
    const states = new Map<string, SnapshotReading>();
    const duplicates: SnapshotReading[] = [];
    const replaced: SnapshotReading[] = [];
    for (const row of this.rows) {
      if (!isData(row)) continue;
      const touched = this.touched.has(row.id);
      const ms = msOf(row);
      const key = readingKey(ms, row.name);
      const twin = seen.get(key);
      if (twin !== undefined && (twin || touched)) duplicates.push(row);
      seen.set(key, touched || !!twin);
      const known = categories.get(row.name ?? '');
      if (!known || isStateEndObservable(known.item)) continue;
      if ((known.category.action ?? 'continuous') !== 'continuous') continue;
      const slot = `${ms} ${known.category.id}`;
      const other = states.get(slot);
      if (
        other &&
        other.name !== row.name &&
        (touched || this.touched.has(other.id))
      ) {
        replaced.push(other);
      }
      states.set(slot, row);
    }
    const show = (rows: readonly SnapshotReading[]) =>
      rows
        .slice(0, 5)
        .map(
          (row) =>
            `${quote(row.name ?? '')} at ${formatTime(msOf(row), clock)}`,
        )
        .join(', ') + (rows.length > 5 ? ` and ${rows.length - 5} more` : '');
    return [
      ...(duplicates.length
        ? [
            `The same observable is now several times at the same instant: ${show(
              duplicates,
            )}. Remove the extra ones with the "deduplicate" operation of edit_readings if this is not intended.`,
          ]
        : []),
      ...(replaced.length
        ? [
            `Several states of the same category at the same instant: ${show(
              replaced,
            )}. These last 0 seconds, because another state starts at that instant.`,
          ]
        : []),
    ];
  }

  /** Relevés changés de rang par rapport à ceux qui n'ont pas bougé. */
  passed(before: readonly SnapshotReading[], moved: ReadonlySet<number>) {
    const ranks = (rows: readonly SnapshotReading[]) => {
      const result = new Map<number, number>();
      let still = 0;
      for (const row of rows) {
        if (!isData(row)) continue;
        if (moved.has(row.id)) result.set(row.id, still);
        else still += 1;
      }
      return result;
    };
    const old = ranks(before);
    return [...ranks(this.rows)].filter(([id, rank]) => old.get(id) !== rank)
      .length;
  }

  /** Relevés non touchés qui entrent dans l'analyse. */
  nowCountedWarning(): string[] {
    const before = this.counted('before');
    const entered = [...this.counted('now')].filter(
      (id) => id > 0 && !before.has(id) && !this.touched.has(id),
    ).length;
    return entered
      ? [
          `${count(
            entered,
            'existing reading was',
            'existing readings were',
          )} outside the session and now counted in the graph and the statistics, because the session was extended.`,
        ]
      : [];
  }
}
