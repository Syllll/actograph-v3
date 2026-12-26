import {
  ReadingTypeEnum,
  resolveChronicleType,
  type ChronicleTypeId,
} from '@actograph/core';
import { ActivityGraph } from '@core/observations/entities/activity-graph.entity';
import { Observation } from '@core/observations/entities/observation.entity';
import { Protocol } from '@core/observations/entities/protocol.entity';
import { Reading } from '@core/observations/entities/reading.entity';
import { lockActiveObservationWrite } from '@core/observations/services/observation-write-lock';
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { toUserId, UserId } from '../contracts/context';
import { McpToolError } from '../contracts/errors';
import type {
  ChronicleSnapshotV1,
  SnapshotReading,
} from '../contracts/snapshot';
import { foldName } from './read/names';
import {
  countRows,
  rawDate,
  readingChunks,
  RowCount,
} from './read/readings-store';

/** Chronique dont l'appartenance a été vérifiée. Données simples, sans entité. */
export interface OwnedChronicle {
  id: number;
  name: string;
  description: string | null;
  /** `normal` ou `example` (colonne `type`). */
  type: string;
  chronicleType: ChronicleTypeId;
  mode: 'calendar' | 'chronometer';
  /**
   * `mode` tel qu'enregistré : null dans les vieilles chroniques, que `mode`
   * lit comme « calendrier ». Pour un export identique à celui de l'application.
   */
  storedMode: string | null;
  meta: Record<string, unknown> | null;
  /** Le chemin lui-même décrit le poste de l'utilisateur : il ne sort pas d'ici. */
  hasVideo: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  protocol: ChronicleSnapshotV1['protocol'];
  activityGraph: ChronicleSnapshotV1['activityGraph'];
  /** Dans l'ordre de l'application ; présent si demandé. */
  readings?: SnapshotReading[];
}

export interface LoadOptions {
  readings?: boolean;
  /** Verrou d'écriture jusqu'à la fin de la transaction. Dans `McpDb.write`. */
  lock?: boolean;
  /**
   * Accepte une chronique à la corbeille, avec son protocole et son graphe. Les
   * relevés supprimés ne sont jamais rendus : rien ne distingue ceux partis
   * avec la chronique de ceux que l'utilisateur avait supprimés avant.
   */
  includeDeleted?: boolean;
}

export interface ListOptions {
  /** Partie du nom, sans tenir compte de la casse ni des accents. */
  search?: string;
  /** Garde les chroniques dont la période observée touche [from, to]. */
  from?: Date;
  to?: Date;
  /**
   * Second tri, sur chaque chronique, pour ce que SQL ne sait pas juger : une
   * date ne couvre pas les mêmes instants selon le fuseau de la chronique.
   */
  keep?: (chronicle: ChronicleSummary) => boolean;
  limit: number;
  /** `nextCursor` de la page précédente. */
  cursor?: number;
}

export interface ChronicleSummary {
  id: number;
  name: string;
  chronicleType: ChronicleTypeId;
  mode: 'calendar' | 'chronometer';
  meta: Record<string, unknown> | null;
  /** Relevés de type `data`, commentaires compris : ce que l'utilisateur a noté. */
  dataReadings: number;
  /** Débuts, Fins et pauses. */
  markers: number;
  firstReadingAt: Date | null;
  lastReadingAt: Date | null;
  updatedAt: Date;
}

export interface ChroniclePage {
  chronicles: ChronicleSummary[];
  nextCursor: number | null;
}

/**
 * Seul accès des outils aux chroniques. Le filtre sur le propriétaire est une
 * condition SQL écrite, jamais un `where` objet : TypeORM retire de celui-ci
 * une valeur `undefined` ou `null`, et rend alors la chronique d'un autre. Les
 * exemples intégrés n'ont pas de propriétaire, ce filtre les écarte.
 */
@Injectable()
export class OwnedChronicles {
  /** Filtre en lot les références de projet sans charger les relevés. */
  async ownedIds(
    manager: EntityManager,
    userId: UserId,
    ids: number[],
    includeDeleted = false,
  ) {
    const owner = toUserId(userId);
    const found = new Set<number>();
    for (let i = 0; i < ids.length; i += 500) {
      const query = manager
        .createQueryBuilder(Observation, 'o')
        .select('o.id')
        .where('o."userId" = :owner AND o.id IN (:...ids)', {
          owner,
          ids: ids.slice(i, i + 500),
        });
      if (includeDeleted) query.withDeleted();
      for (const row of await query.getMany()) found.add(row.id);
    }
    return found;
  }

  async load(
    manager: EntityManager,
    userId: UserId,
    id: number,
    options: LoadOptions = {},
  ): Promise<OwnedChronicle> {
    const owner = toUserId(userId);
    if (!Number.isSafeInteger(id) || id <= 0) throw notFound();
    if (options.lock && !manager.queryRunner?.isTransactionActive) {
      throw new Error('Locking a chronicle requires a transaction');
    }

    const postgres = manager.connection.options.type === 'postgres';
    const find = (lock = false) => {
      const query = manager
        .createQueryBuilder(Observation, 'observation')
        .where('observation.id = :id', { id })
        .andWhere('observation."userId" = :userId', { userId: owner });
      if (options.includeDeleted) query.withDeleted();
      if (lock) query.setLock('pessimistic_write');
      return query.getOne();
    };
    // PostgreSQL relit la ligne après l'attente du verrou : une suppression
    // validée entre-temps la fait disparaître du résultat.
    const observation = await find(options.lock && postgres);
    if (!observation) throw notFound();
    // SQLite : la file de McpDb suffit entre écritures du même processus. La
    // mise à jour neutre prend en plus le verrou du fichier.
    if (options.lock && !postgres && !observation.deletedAt) {
      await lockActiveObservationWrite(manager, id);
    }

    const [protocol, activityGraph] = [
      await this.child(manager, Protocol, id, options.includeDeleted),
      await this.child(manager, ActivityGraph, id, options.includeDeleted),
    ];
    return {
      id: observation.id,
      name: observation.name,
      description: observation.description ?? null,
      type: observation.type,
      ...facts(observation),
      storedMode: observation.mode ?? null,
      meta: observation.meta ?? null,
      hasVideo: Boolean(observation.videoPath),
      createdAt: observation.createdAt,
      updatedAt: observation.updatedAt,
      deletedAt: observation.deletedAt ?? null,
      protocol: protocol && {
        name: protocol.name ?? null,
        description: protocol.description ?? null,
        items: protocol.items,
      },
      activityGraph: activityGraph && {
        name: activityGraph.name ?? null,
        description: activityGraph.description ?? null,
      },
      ...(options.readings && {
        readings: await this.readings(manager, observation),
      }),
    };
  }

  /** Nombre de relevés, pour refuser une chronique avant de la lire. */
  async count(
    manager: EntityManager,
    userId: UserId,
    id: number,
  ): Promise<RowCount> {
    return countRows(manager, await this.load(manager, userId, id));
  }

  async list(
    manager: EntityManager,
    userId: UserId,
    options: ListOptions,
  ): Promise<ChroniclePage> {
    const owner = toUserId(userId);
    const { search, limit, keep } = options;
    const matching = search?.trim()
      ? await this.idsByName(manager, owner, search)
      : undefined;
    if (matching && !matching.length) {
      return { chronicles: [], nextCursor: null };
    }

    // Une chronique de plus que demandé dit s'il y a une page suivante.
    const found: ChronicleSummary[] = [];
    let { cursor } = options;
    while (found.length <= limit) {
      const rows = await this.summaries(manager, owner, {
        ...options,
        cursor,
        matching,
        limit: limit + 1,
      });
      found.push(...(keep ? rows.filter(keep) : rows));
      if (rows.length <= limit) break;
      cursor = rows[rows.length - 1].id;
    }
    const chronicles = found.slice(0, limit);
    return {
      chronicles,
      nextCursor:
        found.length > limit ? chronicles[chronicles.length - 1].id : null,
    };
  }

  private async summaries(
    manager: EntityManager,
    owner: UserId,
    options: ListOptions & { matching?: number[] },
  ): Promise<ChronicleSummary[]> {
    const { from, to, limit, cursor, matching } = options;
    const query = manager
      .createQueryBuilder(Observation, 'observation')
      .leftJoin(
        Reading,
        'reading',
        'reading."observationId" = observation.id AND reading."deletedAt" IS NULL',
      )
      .select('observation.id', 'id')
      .addSelect('COUNT(reading.id)', 'rows')
      .addSelect(
        `COUNT(CASE WHEN reading.type = '${ReadingTypeEnum.DATA}' THEN 1 END)`,
        'data',
      )
      .addSelect('MIN(reading."dateTime")', 'first')
      .addSelect('MAX(reading."dateTime")', 'last')
      .where('observation."userId" = :userId', { userId: owner })
      .groupBy('observation.id')
      // Ordre stable : une chronique modifiée entre deux pages ne se déplace pas.
      .orderBy('observation.id', 'DESC')
      .limit(limit);
    if (matching) {
      query.andWhere('observation.id IN (:...matching)', { matching });
    }
    if (cursor !== undefined) {
      query.andWhere('observation.id < :cursor', { cursor });
    }
    if (from) query.andHaving('MAX(reading."dateTime") >= :from', { from });
    if (to) query.andHaving('MIN(reading."dateTime") <= :to', { to });

    const rows = await query.getRawMany<{
      id: number;
      rows: number | string;
      data: number | string;
      first: Date | string | null;
      last: Date | string | null;
    }>();
    if (!rows.length) return [];

    // Colonnes lues à part, par l'entité : `meta` et les dates y sont converties.
    const observations = await manager
      .createQueryBuilder(Observation, 'observation')
      .where('observation."userId" = :userId', { userId: owner })
      .andWhere('observation.id IN (:...ids)', {
        ids: rows.map(({ id }) => id),
      })
      .getMany();
    const byId = new Map(observations.map((row) => [row.id, row]));
    return rows.flatMap((row) => {
      const observation = byId.get(row.id);
      if (!observation) return [];
      return [
        {
          id: observation.id,
          name: observation.name,
          ...facts(observation),
          meta: observation.meta ?? null,
          dataReadings: Number(row.data),
          markers: Number(row.rows) - Number(row.data),
          firstReadingAt: row.first ? rawDate(row.first) : null,
          lastReadingAt: row.last ? rawDate(row.last) : null,
          updatedAt: observation.updatedAt,
        },
      ];
    });
  }

  /** Comparaison faite ici : `LOWER` de SQLite ignore les lettres accentuées. */
  private async idsByName(
    manager: EntityManager,
    owner: UserId,
    search: string,
  ): Promise<number[]> {
    const wanted = foldName(search);
    const rows = await manager
      .createQueryBuilder(Observation, 'observation')
      .select(['observation.id', 'observation.name'])
      .where('observation."userId" = :userId', { userId: owner })
      .getMany();
    return rows
      .filter(({ name }) => foldName(name).includes(wanted))
      .map(({ id }) => id);
  }

  private async child<T extends Protocol | ActivityGraph>(
    manager: EntityManager,
    entity: new () => T,
    observationId: number,
    includeDeleted = false,
  ): Promise<T | null> {
    const query = manager
      .createQueryBuilder(entity, 'child')
      .where('child."observationId" = :observationId', { observationId });
    if (includeDeleted) query.withDeleted();
    return query.getOne();
  }

  private async readings(
    manager: EntityManager,
    observation: { id: number },
  ): Promise<SnapshotReading[]> {
    const readings: SnapshotReading[] = [];
    for await (const chunk of readingChunks(manager, observation)) {
      readings.push(...chunk);
    }
    return readings;
  }
}

/** Même réponse pour une chronique absente et pour celle d'un autre compte. */
const notFound = () =>
  new McpToolError(
    'NOT_FOUND',
    'No chronicle with this id. It may have been deleted. Call list_chronicles to get the current ids.',
  );

function facts(observation: Observation) {
  const mode: OwnedChronicle['mode'] =
    observation.mode === 'chronometer' ? 'chronometer' : 'calendar';
  return { mode, chronicleType: resolveChronicleType(observation) };
}
