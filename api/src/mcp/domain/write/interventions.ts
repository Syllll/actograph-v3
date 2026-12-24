import { Injectable } from '@nestjs/common';
import { EntityManager, In, SelectQueryBuilder } from 'typeorm';
import type { Door, McpContext } from '../../contracts/context';
import { toUserId, UserId } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import type {
  McpInterventionKind,
  McpInterventionStatus,
} from '../../contracts/settings-api';
import type { ChronicleSnapshotV1 } from '../../contracts/snapshot';
import { McpIntervention } from '../../db/entities/mcp-intervention.entity';
import { ChronicleSize, sizeOf } from './emptying';
import { DAY, EMPTYING_WINDOW_MS, HOUR, writeLimit } from './limits';
import {
  chronicleHash,
  LoadedChronicle,
  pack,
  toSnapshot,
  unpack,
} from './snapshot-codec';
import { activePath, HistoryRow } from './undo-plan';

/** Une intervention sans sa photographie, trop lourde pour une liste. */
export interface InterventionRow extends HistoryRow {
  observationId: number;
  door: Door;
  clientName: string;
  tool: string;
  summary: string;
  status: McpInterventionStatus;
  pinned: boolean;
  createdAt: number;
  undoneAt: number | null;
}

/** Qui écrit : l'IA (contexte d'un outil), ou l'utilisateur dans l'application. */
export type Actor = Pick<McpContext, 'userId' | 'door' | 'clientName'>;

export interface NewIntervention {
  chronicleId: number;
  tool: string;
  kind: McpInterventionKind;
  summary: string;
  /** Null : la chronique n'existait pas, ou était à la corbeille. */
  before: LoadedChronicle | null;
  requestId?: string;
  undoTarget?: number;
}

/** Trace de la première exécution d'un envoi rejoué. */
export interface Replay {
  interventionId: number;
  chronicleId: number;
  contentHash: string | null;
  undone: boolean;
  /** Réponse d'alors ; null si sa photographie a été purgée. */
  result: unknown;
}

const SUMMARY_LENGTH = 300;
const UNDO_REQUEST = /^undo:(\d+):\d+$/;
const REQUEST_ID = /^[\w.-]{8,100}$/;

/**
 * Journal des écritures de l'IA. Toutes les méthodes s'exécutent dans la
 * transaction de l'appelant.
 *
 * Deux informations n'ont pas de colonne à elles :
 * - la cible d'une annulation est dans `requestId` (`undo:<cible>:<instant>`,
 *   forme refusée aux clients) ;
 * - la réponse d'un envoi muni d'un `requestId` suit la photographie dans la
 *   même colonne, après un point, absent de l'alphabet base64.
 */
@Injectable()
export class Interventions {
  /** Toutes celles d'une chronique, de la plus ancienne à la plus récente. */
  async ofChronicles(
    manager: EntityManager,
    userId: UserId,
    chronicleIds: number[],
  ): Promise<InterventionRow[]> {
    if (!chronicleIds.length) return [];
    return this.rows(
      this.select(manager, userId)
        .andWhere('i."observationId" IN (:...chronicleIds)', { chronicleIds })
        .orderBy('i.id', 'ASC'),
    );
  }

  async latest(
    manager: EntityManager,
    userId: UserId,
    options: { chronicleIds?: number[]; limit: number },
  ): Promise<InterventionRow[]> {
    const query = this.select(manager, userId)
      .orderBy('i.id', 'DESC')
      .limit(options.limit);
    if (options.chronicleIds) {
      if (!options.chronicleIds.length) return [];
      query.andWhere('i."observationId" IN (:...ids)', {
        ids: options.chronicleIds,
      });
    }
    return this.rows(query);
  }

  /** Postérieures à `sinceId`, dans l'ordre. */
  async since(
    manager: EntityManager,
    userId: UserId,
    sinceId: number,
    limit: number,
  ): Promise<InterventionRow[]> {
    return this.rows(
      this.select(manager, userId)
        .andWhere('i.id > :sinceId', { sinceId })
        .orderBy('i.id', 'ASC')
        .limit(limit),
    );
  }

  async find(
    manager: EntityManager,
    userId: UserId,
    id: number,
  ): Promise<InterventionRow | undefined> {
    const rows = await this.rows(
      this.select(manager, userId).andWhere('i.id = :id', { id }),
    );
    return rows[0];
  }

  /**
   * Refuse au-delà des plafonds de débit. Le compte étant verrouillé par
   * `McpDb.assertEnabled`, deux appels ne passent pas ensemble sous la limite.
   */
  async assertWithinLimits(
    manager: EntityManager,
    userId: UserId,
    added: { writes: number; creations?: number },
  ): Promise<void> {
    await this.assertRate(
      manager,
      userId,
      added.writes,
      writeLimit('writesPerHour'),
      HOUR,
    );
    if (added.creations) {
      await this.assertRate(
        manager,
        userId,
        added.creations,
        writeLimit('creationsPerDay'),
        DAY,
        'create',
      );
    }
  }

  private async assertRate(
    manager: EntityManager,
    userId: UserId,
    added: number,
    limit: number,
    period: number,
    kind?: McpInterventionKind,
  ): Promise<void> {
    const what = kind ? 'chronicles created' : 'changes made';
    const per = period === HOUR ? 'hour' : '24 hours';
    if (added > limit) {
      throw new McpToolError(
        'LIMIT_REACHED',
        `ActoGraph allows at most ${limit} ${what} through AI assistants per ${per}, and this call alone asks for ${added}. Nothing was changed. Send a smaller call.`,
        { limit },
      );
    }
    const query = this.owned(manager, userId)
      .select('i.createdAt', 'createdAt')
      .andWhere('i.createdAt > :start', { start: Date.now() - period })
      .orderBy('i.createdAt', 'DESC')
      // Celle dont la sortie de la fenêtre libérera assez de place.
      .offset(limit - added)
      .limit(1);
    if (kind) query.andWhere('i.kind = :kind', { kind });
    const blocking = await query.getRawOne<{ createdAt: string | number }>();
    if (!blocking) return;
    const retryAt = new Date(Number(blocking.createdAt) + period).toISOString();
    throw new McpToolError(
      'LIMIT_REACHED',
      `Limit reached: at most ${limit} ${what} through AI assistants per ${per}. Nothing was changed. Retry after ${retryAt}. Tell the user, and group changes into fewer calls: one call can carry many rows.`,
      { limit, retryAt },
    );
  }

  /**
   * Retrouve un envoi déjà traité. Le même identifiant pour un autre outil ou
   * une autre chronique est une erreur de l'IA : lui répondre « déjà fait »
   * lui ferait croire que ce nouvel envoi a eu lieu.
   */
  async replay(
    manager: EntityManager,
    userId: UserId,
    request: { requestId?: string; tool: string; chronicleId?: number },
  ): Promise<Replay | null> {
    const { requestId, tool, chronicleId } = request;
    if (requestId === undefined) return null;
    if (!REQUEST_ID.test(requestId)) {
      throw new McpToolError(
        'INVALID_REQUEST_ID',
        '"requestId" must be 8 to 100 letters, digits, "-", "_" or "." and unique for each new change, for example a UUID. Reuse it only to retry the very same call.',
        { field: 'requestId' },
      );
    }
    const row = await this.owned(manager, userId)
      .andWhere('i."requestId" = :requestId', { requestId })
      .getOne();
    if (!row) return null;
    if (
      row.tool !== tool ||
      (chronicleId !== undefined && row.observationId !== chronicleId)
    ) {
      throw new McpToolError(
        'REQUEST_ID_REUSED',
        'This "requestId" was already used for a different change. Nothing was changed by this call. Send it again with a new "requestId".',
        { field: 'requestId' },
      );
    }
    const packed = row.snapshot?.split('.')[1];
    return {
      interventionId: row.id,
      chronicleId: row.observationId,
      contentHash: row.contentHashAfter,
      undone: row.status === 'undone',
      result: packed ? await unpack(packed) : null,
    };
  }

  /** Enregistre l'intervention avant l'écriture ; `complete` la termine. */
  async record(
    manager: EntityManager,
    actor: Actor,
    intervention: NewIntervention,
  ): Promise<number> {
    const { chronicleId, before, undoTarget } = intervention;
    const userId = toUserId(actor.userId);
    const last = await this.owned(manager, userId)
      .select('MAX(i.createdAt)', 'at')
      .andWhere('i."observationId" = :chronicleId', { chronicleId })
      .getRawOne<{ at: string | number | null }>();
    // Strictement croissant, même si l'horloge du poste recule.
    const createdAt = Math.max(Date.now(), Number(last?.at ?? 0) + 1);
    const { identifiers } = await manager.insert(McpIntervention, {
      userId,
      observationId: chronicleId,
      door: actor.door,
      clientName: actor.clientName,
      tool: intervention.tool,
      kind: intervention.kind,
      summary: intervention.summary.slice(0, SUMMARY_LENGTH),
      requestId:
        undoTarget === undefined
          ? intervention.requestId ?? null
          : `undo:${undoTarget}:${createdAt}`,
      snapshot: before && (await pack(toSnapshot(before))),
      contentHashBefore: before && chronicleHash(before),
      status: 'done',
      pinned:
        before !== null &&
        !(await this.hasSnapshotToday(manager, userId, chronicleId, createdAt)),
      createdAt,
    });
    return Number(identifiers[0].id);
  }

  /** Journée UTC : le fuseau de l'utilisateur n'est pas toujours connu. */
  private hasSnapshotToday(
    manager: EntityManager,
    userId: UserId,
    chronicleId: number,
    at: number,
  ): Promise<boolean> {
    return this.owned(manager, userId)
      .andWhere('i."observationId" = :chronicleId', { chronicleId })
      .andWhere('i."contentHashBefore" IS NOT NULL')
      .andWhere('i.createdAt >= :start', { start: at - (at % DAY) })
      .getExists();
  }

  /** `after` : null si la chronique finit à la corbeille. */
  async complete(
    manager: EntityManager,
    id: number,
    after: LoadedChronicle | null,
    options: { summary?: string; result?: unknown } = {},
  ): Promise<string | null> {
    const contentHashAfter = after && chronicleHash(after);
    await manager.update(
      McpIntervention,
      { id },
      {
        contentHashAfter,
        ...(options.summary !== undefined && {
          summary: options.summary.slice(0, SUMMARY_LENGTH),
        }),
      },
    );
    if (options.result !== undefined) {
      await manager
        .createQueryBuilder()
        .update(McpIntervention)
        .set({ snapshot: () => `COALESCE("snapshot", '') || :packed` })
        .where('id = :id', { id })
        .setParameter('packed', '.' + (await pack(options.result)))
        .execute();
    }
    return contentHashAfter;
  }

  async snapshot(
    manager: EntityManager,
    userId: UserId,
    id: number,
  ): Promise<ChronicleSnapshotV1 | null> {
    const row = await this.owned(manager, userId)
      .andWhere('i.id = :id', { id })
      .getOne();
    const packed = row?.snapshot?.split('.')[0];
    return packed ? unpack<ChronicleSnapshotV1>(packed) : null;
  }

  /** Après une annulation : dit lesquelles ne sont plus en vigueur. */
  async refreshStatuses(
    manager: EntityManager,
    userId: UserId,
    chronicleId: number,
  ): Promise<void> {
    const rows = await this.ofChronicles(manager, userId, [chronicleId]);
    const active = new Set(activePath(rows).map(({ id }) => id));
    const ids = (from: McpInterventionStatus) =>
      rows
        .filter((row) => row.status === from)
        .filter((row) => active.has(row.id) !== (from === 'done'))
        .map(({ id }) => id);
    const undone = ids('done');
    const redone = ids('undone');
    if (undone.length) {
      await manager.update(
        McpIntervention,
        { id: In(undone) },
        { status: 'undone', undoneAt: Date.now() },
      );
    }
    if (redone.length) {
      await manager.update(
        McpIntervention,
        { id: In(redone) },
        { status: 'done', undoneAt: null },
      );
    }
  }

  /**
   * Taille à laquelle comparer une chronique qu'une écriture vide : celle
   * d'avant les interventions de l'IA des 30 dernières minutes.
   *
   * Un travail fait à la main entre deux interventions compte aussi. On retient
   * donc le plus grand de deux états : avant la première intervention de la
   * fenêtre, et avant la dernière suite d'interventions sans travail manuel.
   */
  async emptyingBaseline(
    manager: EntityManager,
    userId: UserId,
    before: LoadedChronicle,
  ): Promise<ChronicleSize> {
    const rows = (await this.ofChronicles(manager, userId, [before.id])).filter(
      // L'intervention en cours est enregistrée, pas encore terminée.
      (row) => row.kind === 'delete' || row.contentHashAfter !== null,
    );
    const start = Date.now() - EMPTYING_WINDOW_MS;
    const recent = rows.filter((row) => row.createdAt > start);
    const now = sizeOf(before);
    if (!recent.length) return now;

    let run: InterventionRow | undefined;
    let hash: string | null = chronicleHash(before);
    for (const row of [...recent].reverse()) {
      if (hash === null || row.contentHashAfter !== hash) break;
      run = row;
      hash = row.contentHashBefore;
    }
    const sizeBefore = async (row: InterventionRow): Promise<ChronicleSize> => {
      if (row.kind === 'create') return { readings: 0, categories: 0 };
      // Photographie purgée, ou retour de corbeille : la précédente disponible.
      const source = rows.filter((r) => r.id <= row.id && r.hasSnapshot).pop();
      const snapshot =
        source && (await this.snapshot(manager, userId, source.id));
      return snapshot ? sizeOf(snapshot) : now;
    };
    const sizes = [
      await sizeBefore(recent[0]),
      run ? await sizeBefore(run) : now,
    ];
    return {
      readings: Math.max(...sizes.map(({ readings }) => readings)),
      categories: Math.max(...sizes.map(({ categories }) => categories)),
    };
  }

  /**
   * Rétention. La première photographie de chaque journée est épinglée : une
   * rafale de petites écritures ne chasse pas l'état d'origine.
   *
   * `keep` : les interventions en cours. `strict: false` pour une annulation,
   * qui ne doit jamais être refusée faute de place.
   */
  async prune(
    manager: EntityManager,
    userId: UserId,
    keep: {
      chronicleIds: number[];
      interventionIds: number[];
      strict: boolean;
    },
  ): Promise<void> {
    const expired = Date.now() - writeLimit('retentionDays') * DAY;
    await manager
      .createQueryBuilder()
      .delete()
      .from(McpIntervention)
      .where('"userId" = :userId', { userId: toUserId(userId) })
      .andWhere('"createdAt" < :expired', { expired })
      .execute();

    const perChronicle = writeLimit('snapshotsPerChronicle');
    const rows = await this.ofChronicles(manager, userId, keep.chronicleIds);
    const surplus = keep.chronicleIds.flatMap((chronicleId) =>
      rows
        .filter((row) => row.observationId === chronicleId)
        .filter((row) => row.hasSnapshot && !row.pinned)
        .slice(0, -perChronicle)
        .map(({ id }) => id),
    );
    await this.dropSnapshots(manager, surplus);

    const budget = writeLimit('snapshotBytesPerUser');
    const sizes = await this.owned(manager, userId)
      .select('i.id', 'id')
      .addSelect('i.pinned', 'pinned')
      .addSelect('i.createdAt', 'createdAt')
      .addSelect('LENGTH(i.snapshot)', 'size')
      .andWhere('i.snapshot IS NOT NULL')
      .orderBy('i.id', 'ASC')
      .getRawMany();
    let total = sizes.reduce((sum, row) => sum + Number(row.size), 0);
    if (total <= budget) return;
    const kept = new Set(keep.interventionIds);
    const evicted: number[] = [];
    for (const row of sizes) {
      if (total <= budget) break;
      if (row.pinned || kept.has(row.id)) continue;
      evicted.push(row.id);
      total -= Number(row.size);
    }
    await this.dropSnapshots(manager, evicted);
    if (total <= budget || !keep.strict) return;
    const days = writeLimit('retentionDays');
    const oldest = sizes.find((row) => !kept.has(row.id));
    throw new McpToolError(
      'UNDO_STORAGE_FULL',
      `ActoGraph keeps the previous state of every chronicle an AI changes for ${days} days, and this account has no room left for it. Nothing was changed, because this change could not have been undone. ${
        oldest
          ? `Room is freed from ${new Date(
              Number(oldest.createdAt) + days * DAY,
            ).toISOString()}.`
          : 'This chronicle is too large to be changed by an AI.'
      } Tell the user, who can still make the change in ActoGraph.`,
    );
  }

  private async dropSnapshots(
    manager: EntityManager,
    ids: number[],
  ): Promise<void> {
    if (!ids.length) return;
    await manager.update(McpIntervention, { id: In(ids) }, { snapshot: null });
  }

  private owned(
    manager: EntityManager,
    userId: UserId,
  ): SelectQueryBuilder<McpIntervention> {
    return manager
      .createQueryBuilder(McpIntervention, 'i')
      .where('i."userId" = :userId', { userId: toUserId(userId) });
  }

  private select(manager: EntityManager, userId: UserId) {
    const query = this.owned(manager, userId).select('i.id', 'id');
    for (const column of COLUMNS) query.addSelect(`i.${column}`, column);
    return query.addSelect('i.snapshot IS NOT NULL', 'hasSnapshot');
  }

  private async rows(
    query: SelectQueryBuilder<McpIntervention>,
  ): Promise<InterventionRow[]> {
    const rows = await query.getRawMany();
    return rows.map(({ requestId, ...row }) => {
      const undo = UNDO_REQUEST.exec(requestId ?? '');
      return {
        ...row,
        pinned: Boolean(row.pinned),
        createdAt: Number(row.createdAt),
        undoneAt: row.undoneAt === null ? null : Number(row.undoneAt),
        undoTarget: undo && Number(undo[1]),
        // Sans « avant », la colonne ne porte que la réponse d'un envoi.
        hasSnapshot: Boolean(row.hasSnapshot) && row.contentHashBefore !== null,
      };
    });
  }
}

const COLUMNS = [
  'observationId',
  'door',
  'clientName',
  'tool',
  'kind',
  'summary',
  'requestId',
  'contentHashBefore',
  'contentHashAfter',
  'status',
  'pinned',
  'createdAt',
  'undoneAt',
] as const;
