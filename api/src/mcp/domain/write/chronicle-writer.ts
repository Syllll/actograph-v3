import { ProjectsService } from '@core/projects/projects.service';
/**
 * Passage obligé de toute écriture d'un outil MCP (`deps.write.writer`).
 *
 * Modifier une chronique :
 *
 *   const outcome = await deps.write.writer.modify(
 *     ctx,
 *     {
 *       tool: 'add_readings',
 *       chronicleId: parseChronicleId(ctx.door, input.chronicleId),
 *       summary: ({ added }) => `Added ${added} readings`,
 *       requestId: input.requestId,
 *       input,
 *     },
 *     async (manager, before) => {
 *       const target = compute(before, input);      // en mémoire, tout valider
 *       await deps.write.confirmations.requireIfEmptying(manager, ctx, {
 *         tool: 'add_readings', before, after: target,
 *         operation: { rows: input.rows }, ticket: input.confirmationTicket,
 *       });                                         // si l'outil peut retirer
 *       await saveDifferences(manager, before, target);
 *       return { added: 60 };                       // JSON simple
 *     },
 *   );
 *   // outcome : { result, replayed, undone, interventionId, chronicleId, contentHash }
 *
 * Créer : `create(ctx, { tool, summary, requestId }, async (manager) => {
 *   …; return { chronicleId, result }; })`.
 *
 * Tout se passe dans une transaction : si `work` échoue, il ne reste ni
 * changement ni intervention. Dans `work` :
 * - n'écrire que par `manager` ; ne jamais appeler `McpDb`, ni une méthode de
 *   service qui prend elle-même la file d'écriture (blocage) ;
 * - `before` est chargé et verrouillé, relevés compris ; ne pas le modifier ;
 * - ne pas attraper les erreurs des confirmations ;
 * - ne jamais écrire `videoPath`.
 *
 * `dryRun` : `work` écrit normalement, puis tout est annulé.
 *
 * `requestId` rejoué, avec les mêmes arguments (`input`) : `work` n'est pas appelé, `replayed` est vrai et `result`
 * est la réponse d'alors (null si elle a été purgée : le dire à l'IA sans
 * refaire l'écriture). `undone` : elle a été annulée depuis.
 */
import { ObservationType } from '@actograph/core';
import { assertObservationQuota } from '@core/observations/services/observation-quota';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { McpToolError } from '../../contracts/errors';
import type { McpProtocolBasis } from '../../contracts/settings-api';
import type { McpCallContext } from '../../contracts/tool';
import { McpDb } from '../../db/mcp-db';
import { OwnedChronicles } from '../owned-chronicles';
import { Confirmations, count, quoteName } from './confirmations';
import { countData } from './emptying';
import { Interventions } from './interventions';
import { writeLimit } from './limits';
import { assertNotRecording } from './recording';
import { chronicleHash, LoadedChronicle, withReadings } from './snapshot-codec';
import { moveToTrash } from './trash';

export interface WriteRequest<T> {
  /** Nom de l'outil. */
  tool: string;
  /** Une phrase en anglais, montrée à l'utilisateur dans l'historique. */
  summary: string | ((result: T) => string);
  /** Ce que l'IA déclare du protocole qu'elle crée, gardé avec le résumé. */
  protocolBasis?: McpProtocolBasis;
  /** Rend un nouvel essai du même envoi sans effet. */
  requestId?: string;
  /** Tous les arguments de l'appel : à donner avec `requestId`. */
  input?: object;
  /**
   * Fait tout, contrôles et plafonds compris, puis annule la transaction : un
   * essai suit ainsi le même chemin que l'écriture. Les identifiants rendus
   * n'existent pas : ne pas les montrer.
   */
  dryRun?: boolean;
  /** L'appel règle l'affichage : l'annuler le rend aussi. */
  touchesDisplay?: boolean;
}

export interface WriteOutcome<T> {
  /** Réponse de `work` ; null seulement pour un envoi rejoué trop ancien. */
  result: T | null;
  replayed: boolean;
  /** Envoi rejoué dont l'écriture a été annulée depuis. */
  undone: boolean;
  interventionId: number;
  chronicleId: number;
  contentHash: string | null;
  /** Interventions plus anciennes que cette écriture empêche d'annuler. */
  evicted: number;
}

export interface DeletedChronicle {
  projects: { id: number; name: string }[];
  chronicleId: number;
  name: string;
  readingCount: number;
  interventionId: number;
}

/** Sort de la transaction d'un essai pour l'annuler ; ne quitte pas `write`. */
class DryRunDone extends Error {
  constructor(readonly outcome: WriteOutcome<unknown>) {
    super('Dry run');
  }
}

@Injectable()
export class ChronicleWriter {
  constructor(
    private readonly db: McpDb,
    private readonly chronicles: OwnedChronicles,
    private readonly interventions: Interventions,
    private readonly confirmations: Confirmations,
    private readonly projects: ProjectsService,
  ) {}

  async modify<T>(
    ctx: McpCallContext,
    request: WriteRequest<T> & { chronicleId: number },
    work: (manager: EntityManager, before: LoadedChronicle) => Promise<T>,
  ): Promise<WriteOutcome<T>> {
    const { tool, chronicleId } = request;
    const requestId = request.dryRun ? undefined : request.requestId;
    return this.write(ctx, request, [chronicleId], async (manager) => {
      await this.interventions.assertWithinLimits(manager, ctx.userId, {
        writes: 1,
      });
      if (request.dryRun) this.interventions.noteDryRun(ctx);
      const before = await this.load(manager, ctx, chronicleId);
      const interventionId = await this.interventions.record(manager, ctx, {
        chronicleId,
        tool,
        kind: 'modify',
        summary: typeof request.summary === 'string' ? request.summary : tool,
        protocolBasis: request.protocolBasis,
        before,
        requestId,
        input: request.input,
        touchesDisplay: request.touchesDisplay,
      });
      const result = await work(manager, before);
      return this.finish(
        manager,
        ctx,
        request,
        { interventionId, chronicleId, result },
        before.readings.length,
      );
    });
  }

  async create<T>(
    ctx: McpCallContext,
    request: WriteRequest<T>,
    work: (
      manager: EntityManager,
    ) => Promise<{ chronicleId: number; result: T }>,
  ): Promise<WriteOutcome<T>> {
    const { tool } = request;
    const requestId = request.dryRun ? undefined : request.requestId;
    return this.write(ctx, request, [], async (manager) => {
      await this.interventions.assertWithinLimits(manager, ctx.userId, {
        writes: 1,
        creations: 1,
      });
      if (request.dryRun) this.interventions.noteDryRun(ctx);
      await assertQuota(manager, ctx.userId);
      const { chronicleId, result } = await work(manager);
      const interventionId = await this.interventions.record(manager, ctx, {
        chronicleId,
        tool,
        kind: 'create',
        summary: typeof request.summary === 'string' ? request.summary : tool,
        protocolBasis: request.protocolBasis,
        before: null,
        requestId,
        input: request.input,
      });
      return this.finish(manager, ctx, request, {
        interventionId,
        chronicleId,
        result,
      });
    });
  }

  /** Met des chroniques à la corbeille, toujours après confirmation. */
  async remove(
    ctx: McpCallContext,
    request: {
      tool: string;
      chronicleIds: number[];
      confirmationTicket?: string;
    },
  ): Promise<{ deleted: DeletedChronicle[]; evicted: number }> {
    const { tool } = request;
    // Verrous toujours pris dans le même ordre.
    const ids = [...new Set(request.chronicleIds)].sort((a, b) => a - b);
    const most = writeLimit('deletionsPerCall');
    if (!ids.length || ids.length > most) {
      throw new McpToolError(
        'LIMIT_REACHED',
        `Send between 1 and ${most} chronicle ids per call. Nothing was changed.`,
        { limit: most },
      );
    }
    return this.confirmations.guard(ctx, () =>
      this.db.write(ids, async (manager) => {
        await this.db.assertEnabled(manager, ctx);
        await this.interventions.assertWithinLimits(manager, ctx.userId, {
          writes: ids.length,
        });
        // Une seule chronique à la fois en mémoire : cinquante grosses
        // chroniques ne doivent pas épuiser le serveur.
        const projects = await this.projects.list(manager, ctx.userId);
        const targets = [];
        for (const id of ids) {
          const chronicle = await this.load(manager, ctx, id);
          targets.push({
            projects: projects
              .filter((p) => p.observationIds.includes(id))
              .map(({ id, name }) => ({ id, name })),
            chronicleId: id,
            name: chronicle.name,
            readingCount: countData(chronicle.readings),
            contentHash: chronicleHash(chronicle),
          });
        }
        const list = targets
          .map(
            ({ name, readingCount, projects }) =>
              `${quoteName(name)} (${count(readingCount, 'reading')})` +
              (projects.length
                ? ' leaving projects ' +
                  projects.map((p) => quoteName(p.name)).join(', ')
                : ''),
          )
          .join(', ');
        await this.confirmations.require(manager, ctx, {
          tool,
          targets,
          operation: targets.map((t) => t.projects),
          ticket: request.confirmationTicket,
          sayToUser: `Move ${count(
            ids.length,
            'chronicle',
          )} to the trash: ${list}? You can ask to restore ${
            ids.length === 1 ? 'it' : 'them'
          } for ${writeLimit('retentionDays')} days.`,
        });

        const deleted: DeletedChronicle[] = [];
        for (const { chronicleId, name, readingCount, projects } of targets) {
          const before = await this.load(manager, ctx, chronicleId, false);
          const interventionId = await this.interventions.record(manager, ctx, {
            chronicleId,
            tool,
            kind: 'delete',
            summary: `Moved ${quoteName(name)} to the trash`,
            before,
            pinned: true,
          });
          await moveToTrash(manager, chronicleId);
          await this.interventions.complete(manager, interventionId, null);
          deleted.push({
            chronicleId,
            name,
            readingCount,
            interventionId,
            projects,
          });
        }
        const evicted = await this.interventions.prune(manager, ctx.userId, {
          chronicleIds: ids,
          interventionIds: deleted.map(({ interventionId }) => interventionId),
          strict: true,
        });
        return { deleted, evicted };
      }),
    );
  }

  /** Début commun : fonction activée, puis envoi déjà traité. */
  private async write<T>(
    ctx: McpCallContext,
    request: WriteRequest<T> & { chronicleId?: number },
    chronicleIds: number[],
    run: (manager: EntityManager) => Promise<WriteOutcome<T>>,
  ): Promise<WriteOutcome<T>> {
    try {
      return await this.confirmations.guard(ctx, () =>
        this.db.write(chronicleIds, async (manager) => {
          await this.db.assertEnabled(manager, ctx);
          if (request.dryRun) throw new DryRunDone(await run(manager));
          // Avant les plafonds : un nouvel essai n'écrit rien, et le refuser
          // ferait croire que le premier a échoué.
          const replay = await this.interventions.replay(
            manager,
            ctx.userId,
            request,
          );
          if (replay) {
            return {
              ...replay,
              result: replay.result as T,
              replayed: true,
              evicted: 0,
            };
          }
          return run(manager);
        }),
      );
    } catch (error) {
      if (!(error instanceof DryRunDone)) throw error;
      return error.outcome as WriteOutcome<T>;
    }
  }

  private async load(
    manager: EntityManager,
    ctx: McpCallContext,
    chronicleId: number,
    checkRecording = true,
  ): Promise<LoadedChronicle> {
    const chronicle = withReadings(
      await this.chronicles.load(manager, ctx.userId, chronicleId, {
        readings: true,
        lock: true,
      }),
    );
    if (checkRecording) {
      const last = await this.interventions.latest(manager, ctx.userId, {
        chronicleIds: [chronicleId],
        limit: 1,
      });
      await assertNotRecording(manager, chronicle, last[0]?.contentHashAfter);
    }
    return chronicle;
  }

  private async finish<T>(
    manager: EntityManager,
    ctx: McpCallContext,
    { summary, protocolBasis, requestId }: WriteRequest<T>,
    done: { interventionId: number; chronicleId: number; result: T },
    readingsBefore = 0,
  ): Promise<WriteOutcome<T>> {
    const { interventionId, chronicleId, result } = done;
    const after = withReadings(
      await this.chronicles.load(manager, ctx.userId, chronicleId, {
        readings: true,
      }),
    );
    if (after.type !== ObservationType.Normal) {
      throw new Error('MCP writes only touch ordinary chronicles');
    }
    const most = writeLimit('readingsPerChronicle');
    if (after.readings.length > Math.max(most, readingsBefore)) {
      throw new McpToolError(
        'TOO_MANY_READINGS',
        `A chronicle can hold at most ${most} readings when changed by an AI; this call would bring it to ${after.readings.length}. Nothing was changed. Split the readings over several chronicles.`,
        { limit: most },
      );
    }
    const contentHash = await this.interventions.complete(
      manager,
      interventionId,
      after,
      {
        ...(typeof summary === 'function' && {
          summary: summary(result),
          protocolBasis,
        }),
        ...(requestId !== undefined && { result: result ?? null }),
      },
    );
    const evicted = await this.interventions.prune(manager, ctx.userId, {
      chronicleIds: [chronicleId],
      interventionIds: [interventionId],
      strict: true,
    });
    return {
      result,
      replayed: false,
      undone: false,
      interventionId,
      chronicleId,
      contentHash,
      evicted,
    };
  }
}

/** À appeler par les outils avant de lire un lot de relevés. */
export function assertReadingsPerCall(added: number): void {
  const most = writeLimit('readingsPerCall');
  if (added <= most) return;
  throw new McpToolError(
    'TOO_MANY_READINGS',
    `One call can carry at most ${most} readings; this one has ${added}. Nothing was changed. Split them into several calls.`,
    { limit: most },
  );
}

/** Quota de chroniques du site ; sans effet sur le bureau. */
export async function assertQuota(
  manager: EntityManager,
  userId: number,
): Promise<void> {
  try {
    await assertObservationQuota(manager, userId);
  } catch (error) {
    if (!(error instanceof ForbiddenException)) throw error;
    const { limit } = error.getResponse() as { limit?: number };
    throw new McpToolError(
      'CHRONICLE_QUOTA_REACHED',
      `This account already holds the maximum number of chronicles (${limit}). Nothing was changed. Tell the user, who can delete chronicles they no longer need.`,
      { limit },
    );
  }
}
