/**
 * Bornes de séance. Un relevé placé avant le Début ou après la Fin est stocké
 * mais ignoré par le graphe et les statistiques, sans aucun message : le
 * serveur tient donc lui-même ces deux relevés, et l'IA n'en envoie jamais.
 */
import {
  compareReadingsByTime,
  getGraphDisplayScope,
  hasOnlyAutomaticStart,
  isManualEntry,
  ReadingTypeEnum,
  type IReading,
} from '@actograph/core';
import type { SnapshotReading } from '../../contracts/snapshot';
import type { NewReading } from './save-readings';

/** Noms donnés par l'application (en français, sa langue par défaut). */
export const START_NAME = 'Début de la chronique';
export const END_NAME = 'Fin de la chronique';

const { DATA, START, STOP } = ReadingTypeEnum;

export interface TimedReading {
  /** Rang dans l'envoi de l'IA. */
  index: number;
  ms: number;
  name: string;
  description: string | null;
  /** Relevé qui existe déjà et change d'instant ; absent : un nouveau relevé. */
  id?: number;
  tempId?: string | null;
}

/** Un relevé de la chronique telle qu'elle sera ; `id` absent : à créer. */
export interface Row {
  id?: number;
  index?: number;
  type: ReadingTypeEnum;
  ms: number;
  name: string | null;
  description: string | null;
  sortOrder: number | null;
  tempId: string | null;
}

export interface MovedBound {
  bound: 'start' | 'end';
  /** Null : ce relevé n'existait pas. */
  fromMs: number | null;
  toMs: number;
}

export interface SessionPlan {
  inserts: NewReading[];
  updates: SnapshotReading[];
  bounds: { startMs: number; endMs: number } | null;
  moved: MovedBound[];
  /** Rangs des relevés envoyés que l'analyse ignorera. */
  excluded: number[];
  /** Relevés déjà présents dont la prise en compte change. */
  nowCounted: number;
  noLongerCounted: number;
  /** Tous les relevés, dans l'ordre, après l'écriture. */
  rows: readonly Row[];
  /** Aucune Fin après le dernier Début, ou aucune Fin. */
  open: boolean;
}

const range = (values: readonly { ms: number }[]) =>
  values.reduce(
    ({ min, max }, { ms }) => ({
      min: Math.min(min, ms),
      max: Math.max(max, ms),
    }),
    { min: Infinity, max: -Infinity },
  );

/**
 * Bornes par défaut : du premier au dernier relevé. Avec un seul instant, la
 * Fin suit d'une milliseconde, comme la propose l'application : un Début et une
 * Fin confondus ne font pas une séance valable.
 */
export function defaultBounds(readings: readonly TimedReading[]) {
  const { min, max } = range(readings);
  return { startMs: min, endMs: max > min ? max : min + 1 };
}

const marker = (type: ReadingTypeEnum, ms: number): Row => ({
  type,
  ms,
  name: type === START ? START_NAME : END_NAME,
  description: null,
  sortOrder: null,
  tempId: null,
});

const toRow = ({
  id,
  index,
  ms,
  name,
  description,
  tempId = null,
}: TimedReading): Row => ({
  id,
  index,
  type: DATA,
  ms,
  name,
  description,
  sortOrder: null,
  tempId,
});

const toReading = (row: Row): IReading => ({
  id: row.id,
  type: row.type,
  dateTime: new Date(row.ms),
  sortOrder: row.sortOrder,
});

export const stored = ({
  type,
  ms,
  name,
  description,
  sortOrder,
  tempId,
}: Row): NewReading => ({
  type,
  name,
  description,
  dateTime: new Date(ms).toISOString(),
  sortOrder,
  tempId,
});

const byTime = (rows: Row[]): Row[] =>
  rows
    .map((row) => ({ row, reading: toReading(row) }))
    .sort((a, b) => compareReadingsByTime(a.reading, b.reading))
    .map(({ row }) => row);

/** Relevés d'une chronique neuve, avec ses bornes s'il y en a. */
export function planNewSession(
  readings: readonly TimedReading[],
  bounds: { startMs: number; endMs: number } | null,
): SessionPlan {
  const rows = readings.map(toRow);
  if (bounds) {
    rows.unshift(marker(START, bounds.startMs));
    rows.push(marker(STOP, bounds.endMs));
  }
  // Tri stable : Début en tête et Fin en queue de leur instant, les relevés
  // simultanés dans l'ordre de l'IA. Puis un rang par relevé, comme l'écran.
  rows.sort((a, b) => a.ms - b.ms);
  rows.forEach((row, rank) => (row.sortOrder = rank));
  return summarize(rows, new Set(), new Map(), []);
}

const fromSnapshot = ({ dateTime, type, ...row }: SnapshotReading): Row => ({
  ...row,
  type: type as ReadingTypeEnum,
  ms: new Date(dateTime).getTime(),
});

/**
 * Place des relevés dans une chronique : nouveaux, ou déjà là (`id`) et qui
 * changent d'instant. `extend` : déplace les bornes le moins possible pour que
 * chaque relevé compte, ou ceux qu'il désigne ; sinon elles ne bougent pas, et
 * `excluded` dit lesquels seraient ignorés.
 */
export function planAddition(
  chronicle: {
    meta: Record<string, unknown> | null;
    readings: readonly SnapshotReading[];
  },
  added: readonly TimedReading[],
  extend: boolean | ((reading: TimedReading) => boolean),
): SessionPlan {
  const moving = new Set(added.map(({ id }) => id));
  const present = byTime(chronicle.readings.map(fromSnapshot));
  const before = present.filter(({ id }) => !moving.has(id));
  const countedBefore = new Set(scopeOf(before).map(({ id }) => id));
  if (!added.length) {
    return summarize(before, countedBefore, new Map(), []);
  }

  const moves = new Map<Row, number>();
  const created: Row[] = [];
  const bounds = defaultBounds(added);
  if (!present.length) {
    created.push(marker(START, bounds.startMs), marker(STOP, bounds.endMs));
  } else if (hasOnlyAutomaticStart(chronicle, present)) {
    // Posé par l'application à l'ouverture d'une saisie manuelle encore vide,
    // à l'heure de cette ouverture : il ne dit rien de l'observation.
    moves.set(before[0], bounds.startMs);
    created.push(marker(STOP, bounds.endMs));
  } else if (extend) {
    const counting =
      typeof extend === 'function' ? added.filter(extend) : added;
    for (const [row, ms] of extendBounds(before, counting)) moves.set(row, ms);
  }

  const after = place(before, added.map(toRow), created, moves);
  const moved: MovedBound[] = [
    ...[...moves]
      .filter(([row, ms]) => row.ms !== ms)
      .map(
        ([row, ms]): MovedBound => ({
          bound: row.type === START ? 'start' : 'end',
          fromMs: row.ms,
          toMs: ms,
        }),
      ),
    ...created.map(
      ({ type, ms }): MovedBound => ({
        bound: type === START ? 'start' : 'end',
        fromMs: null,
        toMs: ms,
      }),
    ),
  ];
  return summarize(after.rows, countedBefore, after.changed, moved);
}

/** Termine la chronique par une Fin, placée après tout ce que contient son instant. */
export function planClosing(
  readings: readonly SnapshotReading[],
  endMs: number,
): SessionPlan {
  const before = byTime(readings.map(fromSnapshot));
  const countedBefore = new Set(scopeOf(before).map(({ id }) => id));
  const after = place(before, [], [marker(STOP, endMs)], new Map());
  return summarize(after.rows, countedBefore, after.changed, [
    { bound: 'end', fromMs: null, toMs: endMs },
  ]);
}

/** Pour chaque relevé hors séance, la borne la plus proche va jusqu'à lui. */
function extendBounds(
  before: readonly Row[],
  added: readonly TimedReading[],
): Map<Row, number> {
  const markers = before.filter(({ type }) => type === START || type === STOP);
  const firstStart = markers.find(({ type }) => type === START);
  const moves = new Map<Row, number>();
  const move = (row: Row, ms: number) => {
    const current = moves.get(row) ?? row.ms;
    moves.set(
      row,
      row.type === START ? Math.min(current, ms) : Math.max(current, ms),
    );
  };
  for (const { ms } of added) {
    if (firstStart && ms < firstStart.ms) {
      move(firstStart, ms);
      continue;
    }
    // Un relevé au même instant qu'une borne est placé du bon côté.
    const nextIndex = markers.findIndex((row) => row.ms >= ms);
    const next = nextIndex < 0 ? undefined : markers[nextIndex];
    const previous = markers[(nextIndex < 0 ? markers.length : nextIndex) - 1];
    if (previous?.type !== STOP || next?.ms === ms) continue;
    if (next?.type === START && next.ms - ms < ms - previous.ms) {
      move(next, ms);
    } else {
      move(previous, ms);
    }
  }
  return moves;
}

/**
 * Met chaque relevé à sa place parmi ceux du même instant : Début d'abord, Fin
 * en dernier, les nouveaux après ceux qui s'y trouvent. Seuls les rangs qui
 * doivent changer sont réécrits.
 */
function place(
  before: readonly Row[],
  added: readonly Row[],
  created: readonly Row[],
  moves: ReadonlyMap<Row, number>,
): { rows: Row[]; changed: Map<number, Row> } {
  const source = new Map<Row, Row>();
  const rows = before.map((row) => {
    const copy = { ...row, ms: moves.get(row) ?? row.ms };
    source.set(copy, row);
    return copy;
  });
  const arriving = (row: Row) => {
    const origin = source.get(row);
    return !origin || origin.ms !== row.ms;
  };
  const touched = new Set(
    [...added, ...created, ...rows.filter(arriving)].map(({ ms }) => ms),
  );
  const instants = new Map<number, Row[]>();
  for (const row of [...rows, ...created]) {
    if (!touched.has(row.ms)) continue;
    const list = instants.get(row.ms) ?? [];
    if (row.type === START && arriving(row)) list.unshift(row);
    else list.push(row);
    instants.set(row.ms, list);
  }
  // Les Fins déplacées ou créées viennent après tout ce qui était là.
  for (const [ms, list] of instants) {
    const late = (row: Row) => row.type === STOP && arriving(row);
    instants.set(ms, [...list.filter((r) => !late(r)), ...list.filter(late)]);
  }
  const newcomers = new Map<number, Row[]>();
  for (const row of added) {
    const list = newcomers.get(row.ms);
    if (list) list.push(row);
    else newcomers.set(row.ms, [row]);
  }
  for (const [ms, list] of newcomers) {
    const present = instants.get(ms) ?? [];
    let position = present.map(({ type }) => type).lastIndexOf(START) + 1;
    while (position < present.length && present[position].type !== STOP) {
      position += 1;
    }
    instants.set(ms, [
      ...present.slice(0, position),
      ...list,
      ...present.slice(position),
    ]);
  }

  const changed = new Map<number, Row>();
  for (const list of instants.values()) {
    // Rangs croissants ; un relevé déjà là garde le sien s'il convient.
    let last = -1;
    for (const row of list) {
      const kept = arriving(row) ? null : row.sortOrder;
      last = kept !== null && kept > last ? kept : last + 1;
      row.sortOrder = last;
    }
  }
  for (const row of rows) {
    const origin = source.get(row) as Row;
    if (origin.ms !== row.ms || origin.sortOrder !== row.sortOrder) {
      changed.set(row.id as number, row);
    }
  }
  for (const row of added) if (row.id !== undefined) changed.set(row.id, row);
  return { rows: byTime([...rows, ...created, ...added]), changed };
}

/** Relevés pris en compte par le graphe et les statistiques. */
function scopeOf(rows: readonly Row[]): Row[] {
  const byReading = new Map(rows.map((row) => [toReading(row), row]));
  return getGraphDisplayScope([...byReading.keys()]).scopedReadings.map(
    (reading) => byReading.get(reading) as Row,
  );
}

function summarize(
  rows: readonly Row[],
  countedBefore: ReadonlySet<number | undefined>,
  changed: ReadonlyMap<number, Row>,
  moved: MovedBound[],
): SessionPlan {
  const counted = new Set(scopeOf(rows));
  const { bounds } = getGraphDisplayScope(rows.map(toReading));
  const existing = rows.filter(
    ({ id, index }) => id !== undefined && index === undefined,
  );
  let last: ReadingTypeEnum | undefined;
  for (const { type } of rows) if (type === START || type === STOP) last = type;
  return {
    rows,
    inserts: rows.filter(({ id }) => id === undefined).map(stored),
    updates: [...changed].map(([id, row]) => ({ id, ...stored(row) })),
    bounds,
    moved,
    excluded: rows
      .flatMap((row) =>
        row.index !== undefined && !counted.has(row) ? [row.index] : [],
      )
      .sort((a, b) => a - b),
    nowCounted: existing.filter(
      (row) => counted.has(row) && !countedBefore.has(row.id),
    ).length,
    noLongerCounted: existing.filter(
      (row) => !counted.has(row) && countedBefore.has(row.id),
    ).length,
    open: rows.length > 0 && last !== STOP,
  };
}

/** L'application n'affiche aucune statistique d'une saisie manuelle sans Fin. */
export const lacksEnd = (chronicle: { meta?: unknown }, plan: SessionPlan) =>
  plan.open && isManualEntry(chronicle);
