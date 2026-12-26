/**
 * Ménage quotidien, pour tous les comptes : `Interventions.prune` ne passe que
 * lors d'une écriture de l'IA, donc jamais plus chez qui a coupé la fonction.
 *
 * - Une chronique que l'IA a mise à la corbeille est effacée pour de bon 30
 *   jours après : passé ce délai, plus rien ne permet de la restaurer, et la
 *   corbeille n'est comptée dans aucun quota. Celles que l'utilisateur a
 *   supprimées lui-même ne sont jamais effacées ici.
 * - Les interventions de plus de 30 jours sont oubliées.
 * - Les photographies d'une chronique supprimée à la main, ou qui n'existe plus,
 *   sont effacées : elles ne servent plus à rien, et gardaient son contenu.
 *
 * Par petits lots, chacun dans sa transaction : ni l'application ni le site
 * n'attendent derrière. Interrompu, il reprend le lendemain où il en était.
 */
import { ActivityGraph } from '@core/observations/entities/activity-graph.entity';
import { Observation } from '@core/observations/entities/observation.entity';
import { Protocol } from '@core/observations/entities/protocol.entity';
import { Reading } from '@core/observations/entities/reading.entity';
import { lockObservationOwner } from '@core/observations/services/observation-quota';
import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { McpProjectIntervention } from '../../db/entities/mcp-project-intervention.entity';
import { EntityManager, In, LessThan } from 'typeorm';
import { McpIntervention } from '../../db/entities/mcp-intervention.entity';
import { McpDb } from '../../db/mcp-db';
import { DAY, MINUTE, writeLimit } from './limits';

const BATCH = 500;
/** Le poste est souvent éteint avant la fin d'une journée. */
const FIRST_RUN_MS = 5 * MINUTE;

/** Dernière intervention d'une chronique, et ce que celle-ci est devenue. */
interface Trace {
  userId: number;
  chronicleId: number;
  /** L'intervention a laissé la chronique à la corbeille. */
  trashedByAi: boolean;
  at: number;
  exists: boolean;
  deletedAt: number | null;
}

/** Faux si elle a été supprimée à la main depuis : ce n'est plus à nous. */
const sameMoment = (deletedAt: number | null, at: number): boolean =>
  deletedAt !== null && Math.abs(deletedAt - at) < DAY;

@Injectable()
export class RetentionJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('McpRetention');
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(private readonly db: McpDb) {}

  // `setInterval`, comme `CronTasks` : `@Interval` ne marche pas avec Node 22.
  onModuleInit(): void {
    const start = () => void this.run();
    this.timers = [setTimeout(start, FIRST_RUN_MS), setInterval(start, DAY)];
    for (const timer of this.timers) timer.unref();
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }

  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.clean();
    } catch {
      // Sans le message : celui de la base peut porter des données.
      this.logger.error('Cleaning of old AI interventions failed');
    } finally {
      this.running = false;
    }
  }

  private async clean(): Promise<void> {
    const expired = Date.now() - writeLimit('retentionDays') * DAY;
    for (const trace of await this.traces()) {
      if (trace.trashedByAi) {
        if (trace.at < expired) await this.erase(trace, expired);
      } else if (!trace.exists || trace.deletedAt !== null) {
        await this.inBatches(trace.userId, (manager) =>
          this.dropSnapshots(manager, trace.chronicleId),
        );
      }
    }
    await this.forget(expired);
    await this.db.write([], (m) =>
      m.delete(McpProjectIntervention, { createdAt: LessThan(expired) }),
    );
  }

  private traces(): Promise<Trace[]> {
    return this.db.read(async (manager) => {
      const lasts = await manager
        .createQueryBuilder(McpIntervention, 'i')
        .select('MAX(i.id)', 'id')
        .groupBy('i."userId"')
        .addGroupBy('i."observationId"')
        .getRawMany<{ id: number }>();
      const traces: Trace[] = [];
      for (let start = 0; start < lasts.length; start += BATCH) {
        const rows = await manager.find(McpIntervention, {
          select: {
            id: true,
            userId: true,
            observationId: true,
            contentHashAfter: true,
            createdAt: true,
          },
          where: {
            id: In(lasts.slice(start, start + BATCH).map(({ id }) => id)),
          },
        });
        const chronicles = await manager.find(Observation, {
          select: { id: true, deletedAt: true },
          where: { id: In(rows.map((row) => row.observationId)) },
          withDeleted: true,
        });
        const byId = new Map(chronicles.map((row) => [row.id, row]));
        for (const row of rows) {
          const chronicle = byId.get(row.observationId);
          const deletedAt = chronicle?.deletedAt?.getTime() ?? null;
          const at = Number(row.createdAt);
          traces.push({
            userId: row.userId,
            chronicleId: row.observationId,
            trashedByAi:
              row.contentHashAfter === null && sameMoment(deletedAt, at),
            at,
            exists: !!chronicle,
            deletedAt,
          });
        }
      }
      return traces;
    });
  }

  private async erase(
    { userId, chronicleId }: Trace,
    expired: number,
  ): Promise<void> {
    await this.inBatches(userId, async (manager) => {
      // Relu sous verrou à chaque lot : une annulation a pu la restaurer.
      if (!(await this.isErasable(manager, userId, chronicleId, expired))) {
        return 0;
      }
      const ids = await manager
        .createQueryBuilder(Reading, 'reading')
        .select('reading.id', 'id')
        .withDeleted()
        .where('reading."observationId" = :chronicleId', { chronicleId })
        .limit(BATCH)
        .getRawMany<{ id: number }>();
      if (ids.length) {
        await manager.delete(Reading, { id: In(ids.map(({ id }) => id)) });
        return BATCH;
      }
      const child = { observation: { id: chronicleId } };
      await manager.delete(Protocol, child);
      await manager.delete(ActivityGraph, child);
      await manager.delete(Observation, { id: chronicleId });
      await manager.delete(McpIntervention, {
        userId,
        observationId: chronicleId,
      });
      return 0;
    });
  }

  private async isErasable(
    manager: EntityManager,
    userId: number,
    chronicleId: number,
    expired: number,
  ): Promise<boolean> {
    const query = manager
      .createQueryBuilder(Observation, 'observation')
      .withDeleted()
      .where('observation.id = :chronicleId', { chronicleId })
      .andWhere('observation."userId" = :userId', { userId });
    if (manager.connection.options.type === 'postgres') {
      query.setLock('pessimistic_write');
    }
    const chronicle = await query.getOne();
    const last = await manager.findOne(McpIntervention, {
      where: { userId, observationId: chronicleId },
      order: { id: 'DESC' },
    });
    if (!chronicle?.deletedAt || !last) return false;
    const at = Number(last.createdAt);
    return (
      last.contentHashAfter === null &&
      at < expired &&
      sameMoment(chronicle.deletedAt.getTime(), at)
    );
  }

  private async dropSnapshots(
    manager: EntityManager,
    chronicleId: number,
  ): Promise<number> {
    const rows = await manager
      .createQueryBuilder(McpIntervention, 'i')
      .select('i.id', 'id')
      .where('i."observationId" = :chronicleId', { chronicleId })
      .andWhere('i.snapshot IS NOT NULL')
      .limit(BATCH)
      .getRawMany<{ id: number }>();
    if (!rows.length) return 0;
    await manager.update(
      McpIntervention,
      { id: In(rows.map(({ id }) => id)) },
      { snapshot: null },
    );
    return rows.length;
  }

  /** La trace d'une mise à la corbeille reste jusqu'à l'effacement. */
  private async forget(expired: number): Promise<void> {
    const old = (manager: EntityManager) =>
      manager
        .createQueryBuilder(McpIntervention, 'i')
        // Avant la jointure : sinon une chronique à la corbeille passe pour
        // absente.
        .withDeleted()
        .leftJoin(
          Observation,
          'observation',
          'observation.id = i.observationId',
        )
        .where('i.createdAt < :expired', { expired })
        .andWhere(
          `(i."contentHashAfter" IS NOT NULL OR observation.id IS NULL
            OR observation."deletedAt" IS NULL
            OR i.id NOT IN (SELECT MAX(id) FROM mcp_interventions GROUP BY "observationId"))`,
        );
    const owners = await this.db.read((manager) =>
      old(manager)
        .select('DISTINCT i."userId"', 'userId')
        .getRawMany<{ userId: number }>(),
    );
    for (const { userId } of owners) {
      await this.inBatches(userId, async (manager) => {
        const rows = await old(manager)
          .select('i.id', 'id')
          .andWhere('i."userId" = :userId', { userId })
          .limit(BATCH)
          .getRawMany<{ id: number }>();
        if (!rows.length) return 0;
        await manager.delete(McpIntervention, {
          id: In(rows.map(({ id }) => id)),
        });
        return rows.length;
      });
    }
  }

  /** Répète un lot, chacun dans sa transaction, tant qu'il est plein. */
  private async inBatches(
    userId: number,
    batch: (manager: EntityManager) => Promise<number>,
  ): Promise<void> {
    let done = BATCH;
    while (done >= BATCH) {
      done = await this.db.write([], async (manager) => {
        try {
          await lockObservationOwner(manager, userId);
        } catch (error) {
          // Compte effacé entre-temps : ses données partent avec lui.
          if (error instanceof NotFoundException) return 0;
          throw error;
        }
        return batch(manager);
      });
    }
  }
}
