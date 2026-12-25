/** Écrit les différences entre une chronique et l'état calculé en mémoire. */
import { validateProtocolStructure, type IProtocolItem } from '@actograph/core';
import { Observation } from '@core/observations/entities/observation.entity';
import { Protocol } from '@core/observations/entities/protocol.entity';
import { Reading } from '@core/observations/entities/reading.entity';
import { EntityManager, In, IsNull } from 'typeorm';
import { McpToolError } from '../../contracts/errors';
import type { SnapshotReading } from '../../contracts/snapshot';
import type { McpCallContext, McpToolDeps } from '../../contracts/tool';
import { missingOriginals } from './originals';
import { chunks, insertReadings, overwriteReadings } from './save-readings';
import type { LoadedChronicle } from './snapshot-codec';

/** Ce qui change ; une clé absente laisse la valeur telle quelle. */
export interface ChronicleTarget {
  name?: string;
  description?: string | null;
  /** Jamais `videoPath` : aucun outil ne l'écrit. */
  mode?: Observation['mode'];
  /** Clés à remplacer dans `meta` ; `null` retire la clé. */
  meta?: Record<string, unknown>;
  items?: readonly IProtocolItem[];
  readings?: readonly SnapshotReading[];
  /** Faux : ce changement ne touche pas ce que l'utilisateur a enregistré. */
  keepOriginals?: boolean;
}

export type ChronicleChanges = ReturnType<typeof changesOf>;

/** Refuse un appel sans effet : son intervention ne ferait rien à annuler. */
export function changesOf(before: LoadedChronicle, target: ChronicleTarget) {
  const readings = readingChanges(before.readings, target.readings);
  const touchesReadings =
    readings.removed.length + readings.changed.length + readings.added.length >
    0;
  const previous = before.protocol?.items ?? '[]';
  const items = target.items && JSON.stringify(target.items);
  const itemsChanged =
    items !== undefined && items !== JSON.stringify(JSON.parse(previous));
  if (
    itemsChanged &&
    validateProtocolStructure(JSON.parse(previous)).valid &&
    !validateProtocolStructure(JSON.parse(items)).valid
  ) {
    throw new Error('Invalid protocol after validation');
  }
  const meta: Record<string, unknown> = {
    ...before.meta,
    ...target.meta,
    ...(touchesReadings &&
      target.keepOriginals !== false &&
      missingOriginals(before)),
  };
  for (const [key, value] of Object.entries(target.meta ?? {})) {
    if (value === null) delete meta[key];
  }
  const { name, description, mode } = target;
  const observation = {
    ...(name !== undefined && name !== before.name && { name }),
    ...(description !== undefined &&
      description !== before.description && { description }),
    ...(mode !== undefined && mode !== before.mode && { mode }),
    ...(JSON.stringify(meta) !== JSON.stringify(before.meta ?? {}) && { meta }),
  };
  if (!touchesReadings && !itemsChanged && !Object.keys(observation).length) {
    throw new McpToolError(
      'NOTHING_TO_CHANGE',
      'The chronicle is already as requested, so nothing was written and there is nothing to undo.',
    );
  }
  return { observation, items: itemsChanged ? items : null, readings };
}

function readingChanges(
  before: readonly SnapshotReading[],
  after: readonly SnapshotReading[] = before,
) {
  const known = new Map(before.map((row) => [row.id, row]));
  const kept = new Set(after.map(({ id }) => id));
  return {
    removed: before.filter(({ id }) => !kept.has(id)).map(({ id }) => id),
    added: after.filter(({ id }) => id < 0),
    changed: after.filter((row) => {
      const old = known.get(row.id);
      return old && old !== row && differs(old, row);
    }),
  };
}

const differs = (a: SnapshotReading, b: SnapshotReading): boolean =>
  a.name !== b.name ||
  a.description !== b.description ||
  a.sortOrder !== b.sortOrder ||
  a.type !== b.type ||
  new Date(a.dateTime).getTime() !== new Date(b.dateTime).getTime();

export async function saveChanges(
  manager: EntityManager,
  { id }: LoadedChronicle,
  { observation, items, readings }: ChronicleChanges,
): Promise<void> {
  if (Object.keys(observation).length) {
    await manager.update(
      Observation,
      { id },
      observation as Partial<Pick<Observation, 'name' | 'meta'>>,
    );
  }
  if (items !== null) {
    const { affected } = await manager.update(
      Protocol,
      { observation: { id }, deletedAt: IsNull() },
      { items },
    );
    if (!affected) {
      throw new McpToolError(
        'PROTOCOL_UNREADABLE',
        'This chronicle has no protocol to change. Nothing was written. Tell the user to open it in ActoGraph.',
      );
    }
  }
  for (const ids of chunks(readings.removed)) {
    await manager.softDelete(Reading, { id: In(ids), observation: { id } });
  }
  await overwriteReadings(manager, id, readings.changed);
  await insertReadings(manager, id, readings.added);
}

/**
 * Demande l'accord de l'utilisateur si l'écriture vide la chronique. Un essai
 * ne le demande pas, il l'annonce : rien n'y est retiré.
 */
export async function guardEmptying(
  manager: EntityManager,
  ctx: McpCallContext,
  { write }: Pick<McpToolDeps, 'write'>,
  request: {
    tool: string;
    before: LoadedChronicle;
    after: Parameters<typeof write.confirmations.wouldEmpty>[3];
    operation: unknown;
    ticket?: string;
    dryRun?: boolean;
  },
): Promise<string[]> {
  const { dryRun, before, after, operation, ...rest } = request;
  if (!dryRun) {
    await write.confirmations.requireIfEmptying(manager, ctx, {
      ...rest,
      before,
      after,
      operation: sortKeys(operation),
    });
    return [];
  }
  return (await write.confirmations.wouldEmpty(manager, ctx, before, after))
    ? [
        'This would remove most of the content of the chronicle: without "dryRun", ActoGraph will first ask for the agreement of the user.',
      ]
    : [];
}

/** Le même envoi, clés écrites dans un autre ordre, garde son ticket. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, sortKeys(item)]),
  );
}
