/**
 * Annotations du graphe pendant une modification. Posées sur un relevé, sur un
 * observable ou sur une catégorie, elles suivent ce qui change, avec les
 * fonctions de `@actograph/core` que l'interface emploie aussi.
 */
import {
  ANNOTATIONS_META_KEY,
  AnnotationItem,
  AnnotationRow,
  AnnotationsState,
  coveredRows,
  followObservableChange,
  followReadingMove,
  isAnnotationRow,
  isContinuousCategory,
  readAnnotations,
  readingsToRanges,
  reconcileAnnotationRows,
  writeAnnotations,
  type IProtocolItem,
} from '@actograph/core';
import type { SnapshotReading } from '../../contracts/snapshot';
import { toCoreReadings } from '../read/chronicle-view';
import type { ProtocolDraft } from './protocol-draft';
import { isData, msOf } from './readings-draft';
import type { LoadedChronicle } from './snapshot-codec';

export interface RowMove {
  row: SnapshotReading;
  toMs: number;
}

export class AnnotationsDraft {
  state: AnnotationsState;

  private readonly initial: AnnotationsState;

  constructor(
    private readonly chronicle: LoadedChronicle,
    items: readonly IProtocolItem[],
  ) {
    // D'abord liées par identifiant : une annotation venue d'un fichier n'a que
    // des noms, qu'un renommage lui ferait perdre.
    this.initial = reconcileAnnotationRows(
      readAnnotations(chronicle.meta),
      items,
    ).state;
    this.state = this.initial;
  }

  private get anchored(): boolean {
    return this.state.items.some((item) => coveredRows(item).length > 0);
  }

  private each(update: (state: AnnotationsState) => AnnotationsState): void {
    const items = this.state.items.map(
      (item) => update({ ...this.state, items: [item] }).items[0],
    );
    this.state = { ...this.state, items };
  }

  /** Une annotation posée exactement sur un relevé déplacé le suit. */
  followMoves(moves: readonly RowMove[], protocol: ProtocolDraft): void {
    if (!this.anchored || !moves.length) return;
    const categories = categoriesByName(protocol);
    const targets = new Map<string, number>();
    for (const { row, toMs } of moves) {
      const category = categories.get(row.name ?? '');
      const key = `${category?.id} ${msOf(row)}`;
      if (category && !targets.has(key)) targets.set(key, toMs);
    }
    this.each((state) => {
      const [item] = state.items;
      const { at, to } = item;
      const covered = coveredRows(item).flatMap(
        ({ categoryId }) => categoryId ?? [],
      );
      const own = [at, ...(to === undefined ? [] : [to])]
        .flatMap((fromMs) => {
          // Plusieurs catégories couvertes : la première dont un relevé bouge.
          const categoryId = covered.find((id) =>
            targets.has(`${id} ${fromMs}`),
          );
          const toMs = targets.get(`${categoryId} ${fromMs}`);
          return categoryId === undefined || toMs === undefined
            ? []
            : [{ categoryId, fromMs, toMs }];
        })
        // Vers l'avant, la fin d'une zone part d'abord : jamais inversée.
        .sort((a, b) =>
          a.toMs > a.fromMs ? b.fromMs - a.fromMs : a.fromMs - b.fromMs,
        );
      return own.reduce(
        (next, move) => followReadingMove(next, move).state,
        state,
      );
    });
  }

  /** Des relevés changent d'observable : ce qui est posé sur leur durée suit. */
  followRenames(
    rows: readonly SnapshotReading[],
    renamed: ReadonlyMap<number, string>,
    protocol: ProtocolDraft,
  ): void {
    if (!this.anchored || !renamed.size) return;
    const categories = categoriesByName(protocol);
    const ends = new Map(
      readingsToRanges(
        toCoreReadings({
          ...this.chronicle,
          readings: rows as SnapshotReading[],
        }),
        protocol.items,
      ).categories.flatMap(({ ranges }) =>
        ranges.map(({ id, end }) => [id, end && end.getTime()] as const),
      ),
    );
    const changes = rows.flatMap((row) => {
      const to = renamed.get(row.id);
      const category = categories.get(row.name ?? '');
      if (to === undefined || !category || !isData(row)) return [];
      const startMs = msOf(row);
      return [
        {
          categoryId: category.id,
          from: row.name as string,
          to,
          startMs,
          endMs: isContinuousCategory(category)
            ? ends.get(`id:${row.id}`) ?? null
            : startMs + 1,
          sameCategory: categories.get(to) === category,
        },
      ];
    });
    this.each((state) => {
      const [{ at, row }] = state.items;
      const change = changes.find(
        ({ categoryId, from, startMs, endMs, sameCategory }) =>
          sameCategory &&
          row?.categoryId === categoryId &&
          row.observable === from &&
          at >= startMs &&
          (endMs === null || at < endMs),
      );
      return change ? followObservableChange(state, change).state : state;
    });
    this.reconcile(protocol);
  }

  /** Les annotations d'un observable retiré passent sur celui qui le remplace. */
  repoint(fromIds: ReadonlySet<string>, to: IProtocolItem): void {
    if (this.state.readOnly) return;
    this.state = {
      ...this.state,
      items: this.state.items.map((item) =>
        withRows(item, (row) =>
          row.observableId && fromIds.has(row.observableId)
            ? { ...row, observableId: to.id }
            : row,
        ),
      ),
    };
  }

  /** Noms et identifiants accordés au protocole, observable déplacé compris. */
  reconcile(protocol: ProtocolDraft): void {
    if (this.state.readOnly) return;
    const homes = new Map(
      protocol.observables().map(({ item, category }) => [item.id, category]),
    );
    const items = this.state.items.map((item) =>
      withRows(item, (row) => {
        const home = homes.get(row.observableId ?? '');
        return home && home.id !== row.categoryId
          ? { ...row, categoryId: home.id }
          : row;
      }),
    );
    this.state = reconcileAnnotationRows(
      { ...this.state, items },
      protocol.items,
    ).state;
  }

  /** Nombre d'annotations changées. */
  changed(): number {
    const before = new Map(this.initial.items.map((item) => [item.id, item]));
    const text = (item: unknown) => JSON.stringify(item);
    const kept = this.state.items.filter(
      (item) => text(before.get(item.id)) === text(item),
    ).length;
    return Math.max(this.state.items.length, before.size) - kept;
  }

  /** Parties du conteneur, hors liste, qui ont changé. */
  changedTexts(): Array<'summary' | 'legend'> {
    return (['summary', 'legend'] as const).filter(
      (key) =>
        JSON.stringify(this.initial[key]) !== JSON.stringify(this.state[key]),
    );
  }

  /** Annotations montrées ou masquées toutes ensemble. */
  visibleChanged(): boolean {
    return this.initial.visible !== this.state.visible;
  }

  /** Clé de `meta` à écrire, ou rien si les annotations n'ont pas changé. */
  metaChange(): Record<string, unknown> {
    return this.changed() || this.changedTexts().length || this.visibleChanged()
      ? { [ANNOTATIONS_META_KEY]: writeAnnotations(this.state) }
      : {};
  }
}

/**
 * Change la ligne visée et celles que couvre une zone. Deux lignes couvertes qui
 * désignent alors le même observable n'en font plus qu'une.
 */
function withRows(
  item: AnnotationItem,
  change: (row: AnnotationRow) => AnnotationRow,
): AnnotationItem {
  const { row, rows } = item;
  const next = { ...item, ...(row && { row: change(row) }) };
  if (!Array.isArray(rows)) return next;
  const seen = new Set<string>();
  next.rows = rows.flatMap((other: unknown) => {
    // Une ligne non comprise est gardée telle quelle.
    if (!isAnnotationRow(other)) return [other as AnnotationRow];
    const changed = change(other);
    const { observableId } = changed;
    if (observableId && seen.has(observableId)) return [];
    if (observableId) seen.add(observableId);
    return [changed];
  });
  return next;
}

const categoriesByName = (protocol: ProtocolDraft) =>
  new Map(protocol.observables().map(({ name, category }) => [name, category]));
