import { Observation } from '@core/observations/entities/observation.entity';
import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { toUserId, UserId } from '../../contracts/context';
import type {
  McpActivityItem,
  McpInterventionView,
} from '../../contracts/settings-api';
import { McpIntervention } from '../../db/entities/mcp-intervention.entity';
import { McpDb } from '../../db/mcp-db';
import { OwnedChronicles } from '../owned-chronicles';
import { InterventionRow, Interventions } from './interventions';
import { chronicleHash, withReadings } from './snapshot-codec';
import { planUndo, UndoPlan } from './undo-plan';

export interface AssistantHistoryEntry extends InterventionRow {
  chronicleName: string;
  /** Null : déjà annulée, ou photographie purgée. */
  plan: UndoPlan<InterventionRow> | null;
}

export interface TrashedChronicle {
  chronicleId: number;
  name: string;
  deletedAt: Date;
  /** La dernière intervention, qui l'a mise à la corbeille. */
  interventionId: number;
}

interface Touched {
  id: number;
  name: string;
  /** Date de mise à la corbeille, ou null. */
  deletedAt: Date | null;
  /** Dernière intervention, et si elle a laissé la chronique à la corbeille. */
  lastId: number;
  trashedByAi: boolean;
}

const MAX_ACTIVITY = 200;

/** Lecture du journal : pour l'IA (`history`) et pour les écrans d'ActoGraph. */
@Injectable()
export class InterventionHistory {
  constructor(
    private readonly db: McpDb,
    private readonly chronicles: OwnedChronicles,
    private readonly interventions: Interventions,
  ) {}

  /**
   * Ce que l'IA peut voir. Une chronique supprimée à la main n'y figure pas,
   * même si l'IA l'avait modifiée auparavant.
   */
  async forAssistant(
    userId: UserId,
    options: { chronicleId?: number; limit: number; clientName?: string },
  ): Promise<{
    interventions: AssistantHistoryEntry[];
    trash: TrashedChronicle[];
  }> {
    return this.db.read(async (manager) => {
      const { chronicleId, limit, clientName } = options;
      const all = await this.touched(manager, userId);
      const visible = new Map(
        all
          .filter((c) => !c.deletedAt || c.trashedByAi)
          .filter(({ id }) => chronicleId === undefined || id === chronicleId)
          .map((c) => [c.id, c]),
      );
      if (chronicleId !== undefined && !visible.has(chronicleId)) {
        // Rend la réponse habituelle pour une chronique absente ou d'autrui.
        await this.chronicles.load(manager, userId, chronicleId);
      }
      const recent = await this.interventions.latest(manager, userId, {
        chronicleIds: [...visible.keys()],
        limit,
      });
      const ids = [...new Set(recent.map((row) => row.observationId))];
      const rows = await this.interventions.ofChronicles(manager, userId, ids);
      const hashes = new Map<number, string | null>();
      for (const id of ids) {
        hashes.set(
          id,
          visible.get(id)?.deletedAt
            ? null
            : chronicleHash(
                withReadings(
                  await this.chronicles.load(manager, userId, id, {
                    readings: true,
                  }),
                ),
              ),
        );
      }
      return {
        interventions: recent.map((row) => {
          const plan = planUndo(
            rows.filter((other) => other.observationId === row.observationId),
            hashes.get(row.observationId) ?? null,
            row.id,
            // Annoncer ce que l'annulation demanderait à cette application-ci.
            clientName === undefined
              ? undefined
              : { clientName, now: Date.now() },
          );
          return {
            ...row,
            chronicleName: visible.get(row.observationId)?.name ?? '',
            plan: plan?.available ? plan : null,
          };
        }),
        trash: [...visible.values()].flatMap(
          ({ id, name, deletedAt, lastId }) =>
            deletedAt
              ? [{ chronicleId: id, name, deletedAt, interventionId: lastId }]
              : [],
        ),
      };
    });
  }

  /** Pour les réglages d'ActoGraph. De la plus récente à la plus ancienne. */
  async listForUser(
    userId: UserId,
    options: { chronicleId?: number; limit?: number } = {},
  ): Promise<McpInterventionView[]> {
    return this.db.read(async (manager) => {
      const { chronicleId, limit = 100 } = options;
      const recent = await this.interventions.latest(manager, userId, {
        ...(chronicleId !== undefined && { chronicleIds: [chronicleId] }),
        limit,
      });
      const touched = new Map(
        (await this.touched(manager, userId)).map((c) => [c.id, c]),
      );
      const rows = await this.interventions.ofChronicles(manager, userId, [
        ...new Set(recent.map((row) => row.observationId)),
      ]);
      return recent.map((row) => {
        const chronicle = touched.get(row.observationId);
        const reachable =
          chronicle && (!chronicle.deletedAt || chronicle.trashedByAi);
        const plan =
          reachable &&
          planUndo(
            rows.filter((other) => other.observationId === row.observationId),
            null,
            row.id,
          );
        return {
          id: row.id,
          observationId: row.observationId,
          observationName: chronicle?.name ?? null,
          door: row.door,
          clientName: row.clientName,
          tool: row.tool,
          kind: row.kind,
          summary: row.summary,
          ...(row.protocolBasis && { protocolBasis: row.protocolBasis }),
          status: row.status,
          createdAt: row.createdAt,
          undoneAt: row.undoneAt,
          canUndo: !!plan && plan.available && !plan.later.length,
        };
      });
    });
  }

  /**
   * Interventions postérieures à `sinceId`, dans l'ordre, 200 au plus : rappeler
   * avec le dernier `interventionId` reçu pour la suite.
   */
  async activity(
    manager: EntityManager,
    userId: UserId,
    sinceId: number,
  ): Promise<McpActivityItem[]> {
    const rows = await this.interventions.since(
      manager,
      userId,
      sinceId,
      MAX_ACTIVITY,
    );
    return rows.map((row) => ({
      observationId: row.observationId,
      interventionId: row.id,
      kind: row.kind,
      clientName: row.clientName,
      summary: row.summary,
      at: row.createdAt,
    }));
  }

  /** Chroniques du compte qui ont au moins une intervention. */
  private async touched(
    manager: EntityManager,
    userId: UserId,
  ): Promise<Touched[]> {
    const owner = toUserId(userId);
    const lasts = await manager
      .createQueryBuilder(McpIntervention, 'i')
      .select('MAX(i.id)', 'id')
      .where('i."userId" = :owner', { owner })
      .groupBy('i.observationId')
      .getRawMany<{ id: number }>();
    if (!lasts.length) return [];
    const rows = await manager.find(McpIntervention, {
      select: { id: true, observationId: true, contentHashAfter: true },
      where: { id: In(lasts.map(({ id }) => id)) },
    });
    const observations = await manager
      .createQueryBuilder(Observation, 'observation')
      .select(['observation.id', 'observation.name', 'observation.deletedAt'])
      .where('observation."userId" = :owner', { owner })
      .andWhere('observation.id IN (:...ids)', {
        ids: rows.map((row) => row.observationId),
      })
      .withDeleted()
      .getMany();
    const last = new Map(rows.map((row) => [row.observationId, row]));
    return observations.map(({ id, name, deletedAt }) => ({
      id,
      name,
      deletedAt: deletedAt ?? null,
      lastId: last.get(id)?.id ?? 0,
      trashedByAi: last.get(id)?.contentHashAfter === null,
    }));
  }
}
