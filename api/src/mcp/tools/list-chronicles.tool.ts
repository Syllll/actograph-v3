import { getLocalTimeZone } from '@actograph/core';
import { McpToolError } from '../contracts/errors';
import { formatChronicleId, parseChronicleId } from '../contracts/ids';
import type { McpToolDefinition } from '../contracts/tool';
import type { ChronicleSummary } from '../domain/owned-chronicles';
import {
  Clock,
  clockOf,
  parsePeriodBound,
  timeFields,
} from '../domain/read/times';

interface Input {
  search?: string;
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
/** Aucun fuseau n'est à plus de 14 heures de l'heure universelle. */
const WIDEST_OFFSET_MS = 14 * 3_600_000;
const UTC: Clock = {
  mode: 'calendar',
  timeZone: 'UTC',
  timeZoneSource: 'stored',
};

/**
 * Borne du filtre. Une date seule couvre le jour entier dans le fuseau de
 * chaque chronique : `widest` les contient tous, pour le premier tri en SQL.
 */
function bound(side: 'from' | 'to', value?: string) {
  if (value === undefined) return undefined;
  try {
    if (!DAY.test(value) && !INSTANT.test(value)) throw new Error('Format');
    const time = parsePeriodBound(value, UTC, side).getTime();
    const margin = DAY.test(value) ? WIDEST_OFFSET_MS : 0;
    return {
      widest: new Date(side === 'from' ? time - margin : time + margin),
      in: (clock: Clock) => parsePeriodBound(value, clock, side).getTime(),
    };
  } catch {
    throw new McpToolError(
      'INVALID_DATE',
      `"${side}" must be a real date such as "2026-12-24", or an instant with its offset such as "2026-12-24T09:30:00+01:00".`,
      { field: side },
    );
  }
}

export const listChroniclesTool: McpToolDefinition<Input> = {
  name: 'list_chronicles',
  title: 'List chronicles',
  description:
    'Lists the chronicles ("chroniques", i.e. recorded observations) of the user, most recently created first, with their type, number of readings ("relevés") and observed period. "dataReadings" is what the user noted, comments included; "markers" counts the start, stop and pause rows apart. Start here to get the chronicle ids that the other tools need. "observed" gives local times in the time zone of each chronicle, or elapsed times in "chronometer" mode. "now" is the current time, to work out words such as "yesterday"; "defaultTimeZone" is the time zone of the computer (null on the website).',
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
          'Keep only chronicles with an observed period ending on or after this date: "2026-12-24" (whole day, in the time zone of each chronicle) or an instant with its offset. Chronicles in chronometer mode have no dates: this filter leaves them out.',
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
    const { door } = ctx;
    const from = bound('from', input.from);
    const to = bound('to', input.to);
    const keep = (chronicle: ChronicleSummary) => {
      const { firstReadingAt, lastReadingAt } = chronicle;
      const clock = clockOf(chronicle, door);
      return (
        clock.mode === 'calendar' &&
        firstReadingAt !== null &&
        lastReadingAt !== null &&
        (!from || lastReadingAt.getTime() >= from.in(clock)) &&
        (!to || firstReadingAt.getTime() <= to.in(clock))
      );
    };
    const options = {
      search: input.search,
      from: from?.widest,
      to: to?.widest,
      ...((from || to) && { keep }),
      limit: input.limit ?? 50,
      cursor:
        input.cursor === undefined
          ? undefined
          : parseChronicleId(door, input.cursor),
    };
    const page = await db.read((manager) =>
      chronicles.list(manager, ctx.userId, options),
    );
    return {
      structured: {
        now: new Date().toISOString(),
        // Le fuseau du serveur web ne dit rien de l'utilisateur.
        defaultTimeZone: door === 'desktop' ? getLocalTimeZone() : null,
        chronicles: page.chronicles.map((chronicle) => {
          const { firstReadingAt, lastReadingAt } = chronicle;
          const clock = clockOf(chronicle, door);
          return {
            id: formatChronicleId(door, chronicle.id),
            name: chronicle.name,
            type: chronicle.chronicleType,
            mode: clock.mode,
            // Sans la phrase de `describeClock`, répétée à chaque ligne.
            ...(clock.mode === 'calendar' && {
              timeZone: clock.timeZone,
              timeZoneSource: clock.timeZoneSource,
            }),
            dataReadings: chronicle.dataReadings,
            markers: chronicle.markers,
            observed: firstReadingAt &&
              lastReadingAt && {
                first: timeFields(firstReadingAt.getTime(), clock),
                last: timeFields(lastReadingAt.getTime(), clock),
              },
            updatedAt: chronicle.updatedAt.toISOString(),
          };
        }),
        nextCursor:
          page.nextCursor === null
            ? null
            : formatChronicleId(door, page.nextCursor),
      },
    };
  },
};
