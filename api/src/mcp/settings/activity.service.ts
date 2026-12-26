import { HttpException, Injectable } from '@nestjs/common';
import { EntityManager, In, IsNull, Not } from 'typeorm';
import { toUserId, UserId } from '../contracts/context';
import { McpToolError } from '../contracts/errors';
import type {
  McpActivityEntry,
  McpActivityItem,
  McpActivityResponse,
  McpInterventionView,
  McpUndoError,
  McpUndoRequest,
  McpUndoResponse,
} from '../contracts/settings-api';
import { activationOf } from '../db/activation';
import { McpConfirmation } from '../db/entities/mcp-confirmation.entity';
import { McpIntervention } from '../db/entities/mcp-intervention.entity';
import { McpProjectIntervention } from '../db/entities/mcp-project-intervention.entity';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { McpDb } from '../db/mcp-db';
import { WriteServices } from '../domain/write/write-services';

/** Même transaction, dans un ordre qui dépend de l'outil : quelques instants. */
const SAME_WRITE = 5000;

/** Ce que l'IA a fait, montré à l'utilisateur, qui peut le défaire. */
@Injectable()
export class McpActivityService {
  constructor(
    private readonly db: McpDb,
    private readonly write: WriteServices,
  ) {}

  /** Sans `since` : aucun élément, seulement le point de départ. */
  async activity(id: UserId, since?: number): Promise<McpActivityResponse> {
    const userId = toUserId(id);
    return this.db.read(async (manager) => {
      const settings = await manager.findOneBy(McpSettings, { userId });
      if (!activationOf(settings).enabled)
        return { items: [], lastId: since ?? 0, lastProjectId: 0 };
      const lastProjectId = await this.lastProject(manager, userId);
      if (since === undefined) {
        const last = await manager
          .createQueryBuilder(McpIntervention, 'i')
          .select('MAX(i.id)', 'id')
          .where('i."userId" = :userId', { userId })
          .getRawOne<{ id: number | string | null }>();
        return { items: [], lastId: Number(last?.id ?? 0), lastProjectId };
      }
      const items = await this.write.history.activity(manager, userId, since);
      return {
        items: await this.describe(manager, userId, items),
        lastId: items[items.length - 1]?.interventionId ?? since,
        lastProjectId,
      };
    });
  }

  private async lastProject(manager: EntityManager, userId: UserId) {
    const last = await manager
      .createQueryBuilder(McpProjectIntervention, 'p')
      .select('MAX(p.id)', 'id')
      .where('p."userId" = :userId', { userId })
      .getRawOne<{ id: number | string | null }>();
    return Number(last?.id ?? 0);
  }

  /** Aussi après une désactivation : couper l'accès n'empêche pas de défaire. */
  async interventions(
    id: UserId,
    options: { chronicleId?: number; limit?: number },
  ): Promise<McpInterventionView[]> {
    const userId = toUserId(id);
    const items = await this.write.history.listForUser(userId, options);
    if (options.chronicleId !== undefined) return items;
    const limit = options.limit ?? 100;
    const projects = await this.write.projects.history.list(userId, limit);
    return [...projects.map((x) => x.view), ...items]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }

  async undo(
    id: UserId,
    interventionId: number,
    { includeLater, projectConfirmation }: McpUndoRequest,
  ): Promise<McpUndoResponse> {
    try {
      if (interventionId < 0)
        return await this.write.projects.history.user(
          toUserId(id),
          -interventionId,
          { includeLater, projectConfirmation },
        );
      const outcome = await this.write.undoer.undoAsUser(
        toUserId(id),
        interventionId,
        { includeLater },
      );
      return {
        interventionId: outcome.interventionId,
        observationId: outcome.chronicleId,
        observationName: outcome.name,
        state: outcome.state,
        reverted: outcome.reverted.map(({ id, summary, createdAt }) => ({
          id,
          summary,
          createdAt,
        })),
        overwroteManualWork: outcome.overwroteManualWork,
        displayChangesReverted: outcome.displayChangesReverted,
      };
    } catch (error) {
      if (!(error instanceof McpToolError)) throw error;
      const { code, message } = error;
      const statusCode = code === 'NOT_FOUND' ? 404 : 409;
      const body: McpUndoError = { statusCode, code, message };
      if (typeof error.details?.projectConfirmation === 'string')
        body.projectConfirmation = error.details.projectConfirmation;
      throw new HttpException(body, statusCode);
    }
  }

  /**
   * Le journal ne dit pas si une écriture a été confirmée. Une suppression l'est
   * toujours ; les autres se retrouvent par le ticket utilisé au même moment.
   */
  private async describe(
    manager: EntityManager,
    userId: UserId,
    items: McpActivityItem[],
  ): Promise<McpActivityEntry[]> {
    if (!items.length) return [];
    const rows = await manager.find(McpIntervention, {
      select: { id: true, tool: true },
      where: { userId, id: In(items.map((item) => item.interventionId)) },
    });
    const tools = new Map(rows.map(({ id, tool }) => [id, tool]));
    const used = await manager.findBy(McpConfirmation, {
      userId,
      usedAt: Not(IsNull()),
    });
    return items.map((item) => {
      const tool = tools.get(item.interventionId) ?? '';
      return {
        ...item,
        tool,
        confirmed:
          item.kind === 'delete' ||
          used.some(
            (confirmation) =>
              confirmation.tool === tool &&
              Math.abs(item.at - Number(confirmation.usedAt)) < SAME_WRITE,
          ),
      };
    });
  }
}
