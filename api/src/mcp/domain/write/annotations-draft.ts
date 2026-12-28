/**
 * Annotations du graphe pendant une modification. Posées sur un relevé, sur un
 * observable ou sur une catégorie, elles suivent ce qui change, avec les
 * fonctions de `@actograph/core` que l'interface emploie aussi.
 */
import {
  ANNOTATIONS_META_KEY,
  AnnotationItem,
  AnnotationsState,
  followObservableChange,
  followReadingMove,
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
    return this.state.items.some(({ row }) => row);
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
      const [{ at, to, row }] = state.items;
      const categoryId = row?.categoryId;
      if (!categoryId) return state;
      const own = [at, ...(to === undefined ? [] : [to])]
        .map((fromMs) => ({
          categoryId,
          fromMs,
          toMs: targets.get(`${categoryId} ${fromMs}`) ?? fromMs,
        }))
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
        item.row?.observableId && fromIds.has(item.row.observableId)
          ? { ...item, row: { ...item.row, observableId: to.id } }
          : item,
      ),
    };
  }

  /** Noms et identifiants accordés au protocole, observable déplacé compris. */
  reconcile(protocol: ProtocolDraft): void {
    if (this.state.readOnly) return;
    const homes = new Map(
      protocol.observables().map(({ item, category }) => [item.id, category]),
    );
    const items = this.state.items.map((item): AnnotationItem => {
      const home = homes.get(item.row?.observableId ?? '');
      return item.row && home && home.id !== item.row.categoryId
        ? { ...item, row: { ...item.row, categoryId: home.id } }
        : item;
    });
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

  /** Clé de `meta` à écrire, ou rien si les annotations n'ont pas changé. */
  metaChange(): Record<string, unknown> {
    return this.changed() || this.changedTexts().length
      ? { [ANNOTATIONS_META_KEY]: writeAnnotations(this.state) }
      : {};
  }
}

const categoriesByName = (protocol: ProtocolDraft) =>
  new Map(protocol.observables().map(({ name, category }) => [name, category]));
