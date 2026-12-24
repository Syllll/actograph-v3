import { McpToolError } from '../contracts/errors';
import { formatChronicleId, parseChronicleId } from '../contracts/ids';
import type { McpToolDefinition } from '../contracts/tool';

interface Input {
  search?: string;
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
}

/** Une date seule couvre le jour entier, en UTC. */
function bound(field: 'from' | 'to', value?: string): Date | undefined {
  if (value === undefined) return undefined;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const instant =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
  const date = day
    ? new Date(`${value}T${field === 'to' ? '23:59:59.999' : '00:00:00.000'}Z`)
    : new Date(instant.test(value) ? value : NaN);
  // `Date` lit le 31 février comme le 3 mars.
  const invalidDay = day && date.getTime() && !date.toJSON().startsWith(value);
  if (!Number.isFinite(date.getTime()) || invalidDay) {
    throw new McpToolError(
      'INVALID_DATE',
      `"${field}" must be a real date such as "2026-12-24", or an instant with its offset such as "2026-12-24T09:30:00+01:00".`,
      { field },
    );
  }
  return date;
}

export const listChroniclesTool: McpToolDefinition<Input> = {
  name: 'list_chronicles',
  title: 'List chronicles',
  description:
    'Lists the chronicles ("chroniques", i.e. recorded observations) of the user, most recently created first, with their type, number of readings ("relevés") and observed period. Start here to get the chronicle ids that the other tools need. Dates are UTC instants; in "chronometer" mode only elapsed times are meaningful, counted from 1989-02-09T00:00:00Z.',
  inputSchema: {
    type: 'object',
    properties: {
      search: {
        type: 'string',
        maxLength: 200,
        description:
          'Keep only chronicles whose name contains this text. Case and accents are ignored.',
      },
      from: {
        type: 'string',
        description:
          'Keep only chronicles with an observed period ending on or after this date. ISO 8601: "2026-12-24" (whole day, UTC) or an instant with its offset.',
      },
      to: {
        type: 'string',
        description:
          'Keep only chronicles with an observed period starting on or before this date. Same formats as "from".',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 200,
        default: 50,
        description: 'Maximum number of chronicles to return.',
      },
      cursor: {
        type: 'string',
        description:
          '"nextCursor" of the previous page, to continue the list with the same filters.',
      },
    },
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  kind: 'read',
  async handler(ctx, input, { db, chronicles }) {
    const options = {
      search: input.search,
      from: bound('from', input.from),
      to: bound('to', input.to),
      limit: input.limit ?? 50,
      cursor:
        input.cursor === undefined
          ? undefined
          : parseChronicleId(ctx.door, input.cursor),
    };
    const page = await db.read((manager) =>
      chronicles.list(manager, ctx.userId, options),
    );
    return {
      structured: {
        chronicles: page.chronicles.map((chronicle) => ({
          id: formatChronicleId(ctx.door, chronicle.id),
          name: chronicle.name,
          type: chronicle.chronicleType,
          mode: chronicle.mode,
          readingCount: chronicle.readingCount,
          firstReadingAt: chronicle.firstReadingAt?.toISOString() ?? null,
          lastReadingAt: chronicle.lastReadingAt?.toISOString() ?? null,
          updatedAt: chronicle.updatedAt.toISOString(),
        })),
        nextCursor:
          page.nextCursor === null
            ? null
            : formatChronicleId(ctx.door, page.nextCursor),
      },
    };
  },
};
