/** Relevés visés par une opération : par identifiants, ou par un filtre. */
import type { SnapshotReading } from '../../contracts/snapshot';
import { quote, quoteList } from '../read/names';
import { Clock, parsePeriodBound } from '../read/times';
import { NameIndex } from './name-index';
import { MAX_ROWS, Problems } from './problems';
import { findCategory, ProtocolDraft } from './protocol-draft';
import { isCommentRow, isData, msOf, ReadingsDraft } from './readings-draft';

export interface SelectInput {
  from?: string;
  to?: string;
  category?: string;
  observable?: string;
  comment?: boolean;
}

export interface Selector {
  ids?: number[];
  select?: SelectInput;
}

const MARKERS: Record<string, string> = {
  start: 'the start of the session',
  stop: 'the end of the session',
  pause_start: 'the start of a pause',
  pause_end: 'the end of a pause',
};

/** Relevés de données désignés par leur identifiant, ou `undefined` si l'un manque. */
export function findReadings(
  draft: ReadingsDraft,
  ids: readonly number[],
  field: string,
  problems: Problems,
): Map<number, SnapshotReading> | undefined {
  const wanted = new Set(ids);
  const found = new Map(
    draft.rows.filter(({ id }) => wanted.has(id)).map((row) => [row.id, row]),
  );
  const missing = [...wanted].filter((id) => !found.has(id));
  const markers = [...found.values()].filter((row) => !isData(row));
  if (missing.length) {
    problems.add({
      field,
      code: 'UNKNOWN_READING',
      message: `${field}: this chronicle has no reading with id ${missing
        .slice(0, 10)
        .join(', ')}${
        missing.length > 10 ? ` and ${missing.length - 10} more` : ''
      }. Ids come from get_readings on the same chronicle; a reading deleted earlier, also by an operation of this call, has none.`,
      rows: rowsOf(ids, missing),
    });
  }
  if (markers.length) {
    const [first] = markers;
    problems.add({
      field,
      code: 'SESSION_MARKER',
      message: `${field}: reading ${first.id} is ${
        MARKERS[first.type] ?? 'a marker of the session'
      }, not an observation. ActoGraph manages the start, the end and the pauses: leave them out. The start and the end follow the readings with "outOfBounds": "extend"; a missing end is added with "closeRecording" in edit_chronicle.`,
      rows: rowsOf(
        ids,
        markers.map(({ id }) => id),
      ),
    });
  }
  return missing.length || markers.length ? undefined : found;
}

const rowsOf = (ids: readonly number[], wrong: readonly number[]) =>
  ids
    .map((id, index) => (wrong.includes(id) ? index : -1))
    .filter((index) => index >= 0)
    .slice(0, MAX_ROWS);

/**
 * Relevés visés, dans l'ordre de l'application, ou `undefined` si un défaut a
 * été noté. `whole` : sans sélection, l'opération porte sur tous.
 */
export function selectReadings(
  draft: ReadingsDraft,
  protocol: ProtocolDraft,
  { ids, select }: Selector,
  clock: Clock | null,
  at: string,
  problems: Problems,
  whole = false,
): SnapshotReading[] | undefined {
  if (ids && select) {
    problems.add({
      field: at,
      code: 'INVALID_SELECTION',
      message: `${at}: send either "ids" or "select", not both.`,
    });
    return undefined;
  }
  if (ids) {
    const found = findReadings(draft, ids, `${at}.ids`, problems);
    return found && draft.rows.filter(({ id }) => found.has(id));
  }
  if (!select && !whole) {
    problems.add({
      field: at,
      code: 'INVALID_SELECTION',
      message: `${at}: say which readings, with "ids" (from get_readings) or "select" (a filter; {} means all the readings).`,
    });
    return undefined;
  }
  const { from, to, category, observable, comment } = select ?? {};
  const field = `${at}.select`;
  const bound = (side: 'from' | 'to', text: string | undefined) => {
    if (text === undefined) return side === 'from' ? -Infinity : Infinity;
    if (!clock) return undefined;
    return problems.try(`${field}.${side}`, () =>
      parsePeriodBound(text, clock, side).getTime(),
    );
  };
  const fromMs = bound('from', from);
  const toMs = bound('to', to);
  if (fromMs !== undefined && toMs !== undefined && fromMs > toMs) {
    problems.add({
      field: `${field}.from`,
      code: 'INVALID_PERIOD',
      message: `${field}: "from" must not be after "to".`,
    });
    return undefined;
  }
  if (comment && (category !== undefined || observable !== undefined)) {
    problems.add({
      field: `${field}.comment`,
      code: 'INVALID_SELECTION',
      message: `${field}: a comment has no category and no observable. Remove "comment", or the other two.`,
    });
    return undefined;
  }
  const item =
    category === undefined
      ? undefined
      : findCategory(protocol, category, `${field}.category`, problems);
  const name =
    observable === undefined
      ? undefined
      : findReadingName(
          draft,
          protocol,
          observable,
          `${field}.observable`,
          problems,
        );
  if (
    fromMs === undefined ||
    toMs === undefined ||
    (category !== undefined && !item) ||
    (observable !== undefined && name === undefined)
  ) {
    return undefined;
  }
  const names = item && new Set((item.children ?? []).map((c) => c.name));
  return draft.rows.filter((row) => {
    const ms = msOf(row);
    return (
      isData(row) &&
      ms >= fromMs &&
      ms <= toMs &&
      (!names || names.has(row.name ?? '')) &&
      (name === undefined || row.name === name) &&
      (comment === undefined || comment === isCommentRow(row))
    );
  });
}

/**
 * Nom porté par des relevés, présent ou non dans le protocole : c'est par lui
 * que se réparent des relevés mal nommés, que l'analyse ignore.
 */
export function findReadingName(
  draft: ReadingsDraft,
  protocol: ProtocolDraft,
  wanted: string,
  field: string,
  problems: Problems,
): string | undefined {
  const byId = protocol.observables().find(({ item }) => item.id === wanted);
  if (byId) return byId.name;
  const index = new NameIndex([
    ...protocol.observables().map(({ name }) => name),
    ...draft.rows
      .filter((row) => isData(row) && !isCommentRow(row))
      .map(({ name }) => name ?? ''),
  ]);
  const match = index.find(wanted);
  if (match.kind === 'found') return match.name;
  const names = index.names();
  const ambiguous = match.kind === 'ambiguous';
  const near = ambiguous ? match.names : problems.suggest(wanted, names);
  problems.add({
    field,
    code: ambiguous ? 'AMBIGUOUS_NAME' : 'UNKNOWN_OBSERVABLE',
    message: `${field}: ${
      ambiguous
        ? `${quote(
            wanted,
          )} matches several names. Send the exact spelling of one:`
        : `no reading and no observable of this chronicle is named ${quote(
            wanted,
          )}. ${near.length ? 'Did you mean' : 'Names:'}`
    } ${quoteList(near.length ? near : names) || 'none'}${
      near.length && !ambiguous ? '?' : '.'
    }`,
    ...(near.length && { suggestions: near.slice(0, 12) }),
  });
  return undefined;
}
