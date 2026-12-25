import { ReadingTypeEnum } from '@actograph/core';
import type { EntityManager } from 'typeorm';
import type { McpContext } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { parseChronicleId } from '../../contracts/ids';
import type { SnapshotReading } from '../../contracts/snapshot';
import type { OwnedChronicle } from '../owned-chronicles';
import { ChronicleDeps, ChronicleView, toView } from './chronicle-view';
import { ENVELOPE_BYTES, jsonSize, MAX_RESULT_BYTES } from './limits';
import { resolveName } from './names';
import {
  countRows,
  findReading,
  Position,
  positionOf,
  ReadingFilter,
  readingPage,
  RowCount,
  usedNames,
} from './readings-store';
import { SessionScope } from './session-scope';
import { describeClock, parsePeriodBound, timeFields } from './times';

export const READING_TYPES = Object.values(ReadingTypeEnum);
const BOUNDARIES = [ReadingTypeEnum.START, ReadingTypeEnum.STOP];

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

/** Une page de relevés, dans l'ordre de l'application, lue seule en SQL. */
export function readingsPage(
  ctx: McpContext,
  { db, chronicles }: ChronicleDeps,
  publicId: string,
  request: ReadingsRequest,
): Promise<Record<string, unknown>> {
  const id = parseChronicleId(ctx.door, publicId);
  return db.read(async (manager) => {
    // Sans les relevés : la page est la seule partie lue.
    const view = toView(ctx, await chronicles.load(manager, ctx.userId, id));
    const { chronicle } = view;
    const filter = await readFilter(manager, view, request);
    const after =
      request.cursor === undefined
        ? null
        : await cursorPosition(manager, chronicle, request.cursor);
    const matching = await countRows(manager, chronicle, filter);
    const scope = new SessionScope(
      await readingPage(manager, chronicle, { types: BOUNDARIES }, null),
    );
    const limit = request.limit ?? 200;
    // Un relevé de plus que demandé dit s'il y a une page suivante.
    const rest = await readingPage(
      manager,
      chronicle,
      filter,
      after,
      limit + 1,
    );
    return fillPage(view, rest, { matching, scope, limit, request });
  });
}

function fillPage(
  view: ChronicleView,
  rest: SnapshotReading[],
  {
    matching,
    scope,
    limit,
    request,
  }: {
    matching: RowCount;
    scope: SessionScope;
    limit: number;
    request: ReadingsRequest;
  },
): Record<string, unknown> {
  const csv = request.format === 'csv';
  const header = csvHeader(view);
  const rows: Array<Record<string, unknown>> = [];
  const lines: string[] = [];
  const truncated: unknown[] = [];
  const name = view.chronicle.name.slice(0, CUT_TEXT);
  // Le nom de la chronique est un texte libre : il compte dans l'enveloppe.
  let room = MAX_RESULT_BYTES - ENVELOPE_BYTES - jsonSize(name);
  for (const reading of rest.slice(0, limit)) {
    let row = describeReading(view, scope, reading);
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
    matching: {
      rows: matching.rows,
      dataReadings: matching.data,
      markers: matching.rows - matching.data,
    },
    returnedRows: rows.length,
    nextCursor: last && rows.length < rest.length ? String(last.id) : null,
    ...(truncated.length && {
      truncatedReadings: truncated,
      note: 'The texts of these readings are too long and were cut.',
    }),
    ...(csv
      ? { csv: [header.join(','), ...lines].join('\n') }
      : { readings: rows }),
  };
}

async function readFilter(
  manager: EntityManager,
  view: ChronicleView,
  { from, to, category, observable, types }: ReadingsRequest,
): Promise<ReadingFilter> {
  const { clock } = view;
  const start =
    from === undefined ? undefined : parsePeriodBound(from, clock, 'from');
  const end = to === undefined ? undefined : parsePeriodBound(to, clock, 'to');
  if (start && end && start > end) {
    throw new McpToolError('INVALID_PERIOD', '"from" must not be after "to".', {
      field: 'from',
    });
  }
  let names = category === undefined ? null : categoryNames(view, category);
  if (observable !== undefined) {
    const name = await observableName(manager, view, observable);
    names = names && !names.includes(name) ? [] : [name];
  }
  return {
    from: start,
    to: end,
    types,
    ...(names && { names }),
  };
}

function categoryNames(view: ChronicleView, wanted: string): string[] {
  const name = resolveName(wanted, {
    what: 'category',
    candidates: view.categories.map((category) => category.name),
    chronicleId: view.id,
    field: 'category',
  });
  return [
    ...new Set(
      view.categories
        .filter((category) => category.name === name)
        .flatMap(({ observables }) => observables.map((item) => item.name)),
    ),
  ];
}

/** Un relevé peut porter un nom absent du protocole : il doit rester trouvable. */
async function observableName(
  manager: EntityManager,
  view: ChronicleView,
  wanted: string,
): Promise<string> {
  const known = view.categories.flatMap(({ observables }) =>
    observables.map(({ name }) => name),
  );
  if (known.includes(wanted)) return wanted;
  // Les commentaires ont chacun leur texte : lus seulement s'ils sont cherchés.
  const comments = wanted.trimStart().startsWith('#');
  const used = await usedNames(manager, view.chronicle, { comments });
  return resolveName(wanted, {
    what: 'observable',
    candidates: [...known, ...used],
    chronicleId: view.id,
    field: 'observable',
  });
}

/**
 * Le curseur est le dernier relevé rendu, pas un rang : un relevé ajouté ou
 * supprimé avant lui ne fait ni sauter ni répéter une ligne.
 */
async function cursorPosition(
  manager: EntityManager,
  chronicle: OwnedChronicle,
  cursor: string,
): Promise<Position> {
  // Au-delà de neuf chiffres, PostgreSQL refuserait la valeur avec une erreur.
  const id = /^[1-9]\d{0,8}$/.test(cursor) ? Number(cursor) : null;
  const reading = id && (await findReading(manager, chronicle, id));
  if (!reading) {
    throw new McpToolError(
      'INVALID_CURSOR',
      'This cursor does not match any reading of this chronicle. Send "nextCursor" exactly as returned, or start again without a cursor if the chronicle has changed.',
      { field: 'cursor' },
    );
  }
  return positionOf(reading);
}

function describeReading(
  view: ChronicleView,
  scope: SessionScope,
  reading: SnapshotReading,
): Record<string, unknown> {
  const outside = scope.outside(reading);
  return {
    id: reading.id,
    type: reading.type,
    observable: reading.name ?? null,
    ...timeFields(Date.parse(reading.dateTime), view.clock),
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
