import {
  compareReadingsByTime,
  getGraphDisplayScope,
  isStateEndObservable,
  ReadingTypeEnum,
  type IProtocolItem,
  type IReading,
} from '@actograph/core';
import type { McpContext } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { formatChronicleId, parseChronicleId } from '../../contracts/ids';
import { contentHash } from '../../contracts/snapshot';
import type { McpToolDeps } from '../../contracts/tool';
import type { OwnedChronicle } from '../owned-chronicles';
import type { RowCount } from './readings-store';
import { Clock, clockOf } from './times';

/** Pourquoi un relevé est ignoré par le graphe et les statistiques. */
export type OutsideReason = 'before_start' | 'after_end' | 'between_sessions';

export interface CategoryView {
  item: IProtocolItem;
  name: string;
  /** `state` : un état à la fois, avec une durée. `event` : sans durée. */
  kind: 'state' | 'event';
  observables: Array<{
    item: IProtocolItem;
    name: string;
    /** Observable réservé qui termine un état (« Fin · … »). */
    stateEnd: boolean;
  }>;
}

/** Une chronique de l'utilisateur, prête à être lue par les outils. */
export interface ChronicleView {
  /** Identifiant public, préfixé par la porte. */
  id: string;
  chronicle: OwnedChronicle;
  clock: Clock;
  /** Éléments tels qu'enregistrés : c'est eux que reçoit @actograph/core. */
  items: IProtocolItem[];
  /** Faux si le protocole enregistré n'est pas lisible. */
  protocolReadable: boolean;
  categories: CategoryView[];
  /** Tous les relevés, dans l'ordre de l'application. */
  readings: IReading[];
  /** Relevés pris en compte par le graphe et les statistiques, et leurs bornes. */
  scoped: IReading[];
  bounds: { startMs: number; endMs: number } | null;
  outside: ReadonlyMap<IReading, OutsideReason>;
}

export type ChronicleDeps = Pick<McpToolDeps, 'db' | 'chronicles'>;

/** Relevés compris. Une chronique absente ou d'un autre compte : `NOT_FOUND`. */
export async function loadView(
  ctx: McpContext,
  { db, chronicles }: ChronicleDeps,
  publicId: string,
): Promise<ChronicleView> {
  const id = parseChronicleId(ctx.door, publicId);
  const chronicle = await db.read((manager) =>
    chronicles.load(manager, ctx.userId, id, { readings: true }),
  );
  return toView(ctx, chronicle);
}

/** Taille de chaque chronique, sans la lire. Mêmes refus que `loadView`. */
export async function countRowsOf(
  ctx: McpContext,
  { db, chronicles }: ChronicleDeps,
  publicIds: readonly string[],
): Promise<RowCount[]> {
  // Un identifiant invalide est refusé avant de lire quoi que ce soit.
  const ids = publicIds.map((id) => parseChronicleId(ctx.door, id));
  return db.read(async (manager) => {
    const counts: RowCount[] = [];
    for (const id of ids) {
      counts.push(await chronicles.count(manager, ctx.userId, id));
    }
    return counts;
  });
}

export function toView(
  ctx: Pick<McpContext, 'door'>,
  chronicle: OwnedChronicle,
): ChronicleView {
  const items = parseItems(chronicle.protocol?.items);
  const readings = toCoreReadings(chronicle).sort(compareReadingsByTime);
  const { scopedReadings, bounds } = getGraphDisplayScope(readings);
  return {
    id: formatChronicleId(ctx.door, chronicle.id),
    chronicle,
    clock: clockOf(chronicle, ctx.door),
    items: items ?? [],
    protocolReadable: items !== null,
    categories: (items ?? [])
      .filter((item) => item.type === 'category')
      .map(toCategory),
    readings,
    scoped: scopedReadings,
    bounds,
    outside: findOutside(readings, scopedReadings),
  };
}

/** Relevés au format de @actograph/core. */
export function toCoreReadings(chronicle: OwnedChronicle): IReading[] {
  return (chronicle.readings ?? []).map((reading) => ({
    ...reading,
    type: reading.type as ReadingTypeEnum,
    dateTime: new Date(reading.dateTime),
  }));
}

/**
 * Empreinte du contenu, à calculer partout de cette façon : deux outils qui
 * la calculeraient sur des champs différents verraient des changements qui
 * n'existent pas.
 */
export function chronicleContentHash(chronicle: OwnedChronicle): string {
  return contentHash({
    observation: {
      name: chronicle.name,
      description: chronicle.description,
      mode: chronicle.mode,
      meta: chronicle.meta,
    },
    protocol: chronicle.protocol,
    readings: chronicle.readings ?? [],
  });
}

/** Un nom qui commence par « # » est un commentaire, jamais compté. */
export const isComment = (reading: Pick<IReading, 'type' | 'name'>): boolean =>
  reading.type === ReadingTypeEnum.DATA && !!reading.name?.startsWith('#');

/** Refus d'un calcul ou d'un export qui a besoin du protocole. */
export function assertProtocolReadable(view: ChronicleView): void {
  if (!view.protocolReadable) {
    throw new McpToolError(
      'PROTOCOL_UNREADABLE',
      `The protocol stored in ${view.id} is damaged and cannot be read. Tell the user; its readings are still available through get_readings.`,
    );
  }
}

/** `null` : texte enregistré illisible. Un protocole absent est vide. */
function parseItems(text: string | null | undefined): IProtocolItem[] | null {
  if (!text) return [];
  try {
    const items: unknown = JSON.parse(text);
    return Array.isArray(items) &&
      items.every((item) => item !== null && typeof item === 'object')
      ? items
      : null;
  } catch {
    return null;
  }
}

function toCategory(item: IProtocolItem): CategoryView {
  return {
    item,
    name: item.name ?? '',
    // Même règle que les statistiques : une action absente vaut « continue ».
    kind: !item.action || item.action === 'continuous' ? 'state' : 'event',
    observables: (item.children ?? []).map((child) => ({
      item: child,
      name: child.name ?? '',
      stateEnd: isStateEndObservable(child),
    })),
  };
}

function findOutside(
  readings: IReading[],
  scoped: IReading[],
): Map<IReading, OutsideReason> {
  const kept = new Set(scoped);
  const outside = new Map<IReading, OutsideReason>();
  if (!scoped.length) return outside;
  const first = readings.indexOf(scoped[0]);
  const last = readings.lastIndexOf(scoped[scoped.length - 1]);
  readings.forEach((reading, index) => {
    if (kept.has(reading)) return;
    outside.set(
      reading,
      index < first
        ? 'before_start'
        : index > last
        ? 'after_end'
        : 'between_sessions',
    );
  });
  return outside;
}
