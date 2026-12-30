import {
  projectDuplicateGroups,
  type ProjectData,
  type ProjectDuplicate,
  type ProjectEdit,
} from '@actograph/core';

export const SAME_TIME_ANSWERS = ['copy', 'separate', 'session'] as const;
export type SameTimeAnswer = (typeof SAME_TIME_ANSWERS)[number];
/** What a set of chronicles shares with others shown above it. */
export interface SameTimeLink {
  kind: 'overlap' | 'inside' | 'contains' | 'partial' | 'contained';
  ids: number[];
}
export interface SameTimeBlock {
  /** Several chronicles: they hold exactly the same readings. */
  ids: number[];
  links: SameTimeLink[];
}

const kinds = {
  overlap: ['overlap', 'overlap'],
  same: ['inside', 'inside'],
  inside: ['inside', 'contains'],
  partial: ['partial', 'contained'],
} as const;

/** The chronicles of one question: copies together first, then what each of the
 * others shares with those above it. */
export function sameTimeBlocks(ids: number[], pairs: ProjectDuplicate[]): SameTimeBlock[] {
  const mine = pairs.filter((d) => ids.includes(d.sourceId) && ids.includes(d.mergedId));
  const copies = projectDuplicateGroups(mine.filter((d) => d.kind === 'same')).map((g) =>
    ids.filter((id) => g.ids.includes(id))
  );
  const alone = ids.filter((id) => !copies.some((set) => set.includes(id))).map((id) => [id]);
  const above: number[] = [];
  return [...copies, ...alone].map((block) => {
    const found = new Map<SameTimeLink['kind'], number[]>();
    for (const other of above)
      for (const d of mine) {
        const forward = block.includes(d.sourceId) && d.mergedId === other;
        if (!forward && !(block.includes(d.mergedId) && d.sourceId === other)) continue;
        const kind = kinds[d.kind][forward ? 0 : 1];
        const list = found.get(kind) ?? [];
        if (!list.includes(other)) found.set(kind, [...list, other]);
      }
    above.push(...block);
    return { ids: block, links: [...found].map(([kind, ids]) => ({ kind, ids })) };
  });
}

/** Chronicles still to be asked about once this answer is given. */
export function sameTimeRest(
  ids: number[],
  pairs: ProjectDuplicate[],
  answer: SameTimeAnswer,
  chosen: number[],
  reference?: number
) {
  const gone = answer === 'separate' ? [] : chosen.filter((id) => id !== reference);
  const left = pairs.filter(
    ({ sourceId: a, mergedId: b }) =>
      ids.includes(a) &&
      ids.includes(b) &&
      !gone.includes(a) &&
      !gone.includes(b) &&
      !(answer === 'separate' && chosen.includes(a) && chosen.includes(b))
  );
  return ids.filter((id) => left.some((d) => d.sourceId === id || d.mergedId === id));
}

/** Removed chronicles whose readings would no longer be in any chronicle kept here. */
export function sameTimeLost(ids: number[], pairs: ProjectDuplicate[], removed: number[]) {
  const kept = (id: number) => ids.includes(id) && !removed.includes(id);
  return removed.filter(
    (id) =>
      !pairs.some(
        ({ sourceId: a, mergedId: b, kind }) =>
          (kind === 'same' && ((a === id && kept(b)) || (b === id && kept(a)))) ||
          (kind === 'inside' && a === id && kept(b))
      )
  );
}

/** Takes an answer back: the members, their order, their groups and what was declared
 * different are again as they were. Only valid on the project the answer produced. */
export function undoAnswer(before: ProjectData, after: ProjectData): ProjectEdit {
  const now = new Map(after.members.map((m) => [m.observationId, m]));
  const place = (m: ProjectData['members'][number]) => JSON.stringify([m.values, m.secondOf]);
  const add = before.members.filter((m) => !now.has(m.observationId)).map((m) => m.observationId);
  return {
    ...(add.length && { add }),
    order: before.members.map((m) => m.observationId),
    assignments: before.members
      .filter((m) => {
        const current = now.get(m.observationId);
        return !current || place(current) !== place(m);
      })
      .map(({ observationId, values, secondOf }) => ({ observationId, values, secondOf })),
    separated: before.separate ?? [],
  };
}
