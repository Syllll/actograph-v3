import { ReadingTypeEnum, type IReading } from '@actograph/core';
import { McpToolError } from '../../contracts/errors';
import { chronicleContentHash, ChronicleView } from './chronicle-view';
import { ENVELOPE_BYTES, jsonSize, MAX_RESULT_BYTES } from './limits';
import { resolveName } from './names';
import { describeClock, parsePeriodBound, timeFields } from './times';

export const READING_TYPES = Object.values(ReadingTypeEnum);

export interface ReadingsRequest {
  from?: string;
  to?: string;
  category?: string;
  observable?: string;
  types?: string[];
  limit?: number;
  cursor?: string;
  format?: 'json' | 'csv';
}

/** Longueur gardée d'un texte qui ne tiendrait pas à lui seul dans une page. */
const CUT_TEXT = 2_000;

/** Une page de relevés, dans l'ordre de l'application. */
export function readingsPage(
  view: ChronicleView,
  request: ReadingsRequest,
): Record<string, unknown> {
  const matching = filterReadings(view, request);
  const start = request.cursor ? afterCursor(view, request.cursor) : 0;
  const rank = new Map(view.readings.map((reading, index) => [reading, index]));
  const rest = matching.filter((reading) => (rank.get(reading) ?? 0) >= start);

  const csv = request.format === 'csv';
  const header = csvHeader(view);
  const rows: Array<Record<string, unknown>> = [];
  const lines: string[] = [];
  const truncated: unknown[] = [];
  const name = view.chronicle.name.slice(0, CUT_TEXT);
  // Le nom de la chronique est un texte libre : il compte dans l'enveloppe.
  let room = MAX_RESULT_BYTES - ENVELOPE_BYTES - jsonSize(name);
  for (const reading of rest.slice(0, request.limit ?? 200)) {
    let row = describeReading(view, reading);
    let line = csv ? csvLine(header, row) : '';
    let size = jsonSize(csv ? line : row) + 1;
    if (size > room && !rows.length) {
      row = {
        ...row,
        ...cut('observable', row.observable),
        ...cut('description', row.description),
      };
      truncated.push(reading.id);
      line = csv ? csvLine(header, row) : '';
      size = jsonSize(csv ? line : row) + 1;
    }
    if (size > room) break;
    room -= size;
    rows.push(row);
    lines.push(line);
  }

  const last = rows[rows.length - 1];
  return {
    id: view.id,
    name,
    ...describeClock(view.clock),
    total: matching.length,
    returned: rows.length,
    nextCursor: last && rows.length < rest.length ? String(last.id) : null,
    ...(truncated.length && {
      truncatedReadings: truncated,
      note: 'The texts of these readings are too long and were cut.',
    }),
    contentHash: chronicleContentHash(view.chronicle),
    ...(csv
      ? { csv: [header.join(','), ...lines].join('\n') }
      : { readings: rows }),
  };
}

function filterReadings(
  view: ChronicleView,
  { from, to, category, observable, types }: ReadingsRequest,
): IReading[] {
  const { clock } = view;
  const fromMs =
    from === undefined
      ? -Infinity
      : parsePeriodBound(from, clock, 'from').getTime();
  const toMs =
    to === undefined ? Infinity : parsePeriodBound(to, clock, 'to').getTime();
  if (fromMs > toMs) {
    throw new McpToolError('INVALID_PERIOD', '"from" must not be after "to".', {
      field: 'from',
    });
  }
  const names = category === undefined ? null : categoryNames(view, category);
  // Un relevé peut porter un nom absent du protocole : il doit rester trouvable.
  const name =
    observable === undefined
      ? null
      : resolveName(observable, {
          what: 'observable',
          candidates: observableNames(view),
          chronicleId: view.id,
          field: 'observable',
        });
  return view.readings.filter((reading) => {
    const ms = reading.dateTime.getTime();
    const data = reading.type === ReadingTypeEnum.DATA;
    return (
      ms >= fromMs &&
      ms <= toMs &&
      (!types || types.includes(reading.type)) &&
      (!names || (data && names.has(reading.name ?? ''))) &&
      (name === null || (data && reading.name === name))
    );
  });
}

function categoryNames(view: ChronicleView, wanted: string): Set<string> {
  const name = resolveName(wanted, {
    what: 'category',
    candidates: view.categories.map((category) => category.name),
    chronicleId: view.id,
    field: 'category',
  });
  return new Set(
    view.categories
      .filter((category) => category.name === name)
      .flatMap(({ observables }) => observables.map((item) => item.name)),
  );
}

function* observableNames(view: ChronicleView): Iterable<string> {
  for (const { observables } of view.categories) {
    for (const { name } of observables) yield name;
  }
  for (const { type, name } of view.readings) {
    if (type === ReadingTypeEnum.DATA && name) yield name;
  }
}

/**
 * Le curseur est le dernier relevé rendu, pas un rang : un relevé ajouté ou
 * supprimé avant lui ne fait ni sauter ni répéter une ligne.
 */
function afterCursor(view: ChronicleView, cursor: string): number {
  const index = view.readings.findIndex(({ id }) => String(id) === cursor);
  if (index < 0) {
    throw new McpToolError(
      'INVALID_CURSOR',
      'This cursor does not match any reading of this chronicle. Send "nextCursor" exactly as returned, or start again without a cursor if the chronicle has changed.',
      { field: 'cursor' },
    );
  }
  return index + 1;
}

function describeReading(
  view: ChronicleView,
  reading: IReading,
): Record<string, unknown> {
  const outside = view.outside.get(reading);
  return {
    id: reading.id,
    type: reading.type,
    observable: reading.name ?? null,
    ...timeFields(reading.dateTime.getTime(), view.clock),
    ...(reading.description && { description: reading.description }),
    ...(outside && { outside }),
  };
}

const cut = (key: string, value: unknown) =>
  typeof value === 'string' && value.length > CUT_TEXT
    ? { [key]: value.slice(0, CUT_TEXT) }
    : {};

const csvHeader = ({ clock }: ChronicleView): string[] => [
  'id',
  'type',
  'observable',
  ...(clock.mode === 'chronometer'
    ? ['elapsed', 'elapsedMs']
    : ['local', 'instant']),
  'description',
  'outside',
];

const csvLine = (header: string[], row: Record<string, unknown>): string =>
  header
    .map((key) => {
      const text = String(row[key] ?? '');
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    })
    .join(',');
