import { lockObservationOwner } from '@core/observations/services/observation-quota';
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { UserId } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { formatInterventionId } from '../../contracts/ids';
import type { McpCallContext } from '../../contracts/tool';
import { McpDb } from '../../db/mcp-db';
import { OwnedChronicles } from '../owned-chronicles';
import { assertQuota } from './chronicle-writer';
import { Confirmations, quoteName } from './confirmations';
import { Actor, InterventionRow, Interventions } from './interventions';
import { writeLimit } from './limits';
import { assertNotRecording } from './recording';
import { Restorer } from './restorer';
import { chronicleHash, withReadings } from './snapshot-codec';
import { moveToTrash } from './trash';
import { planUndo, UndoPlan } from './undo-plan';

export interface UndoOutcome {
  chronicleId: number;
  name: string;
  /** L'annulation elle-même : la désigner refait ce qui vient d'être annulé. */
  interventionId: number;
  /** De la plus récente à la plus ancienne ; la dernière est la cible. */
  reverted: InterventionRow[];
  state: 'active' | 'trash';
  /** Un travail fait à la main a été défait aussi ; annuler ceci le rend. */
  overwroteManualWork: boolean;
}

interface UndoRequest {
  tool: string;
  chronicleId: number;
  toInterventionId?: number;
  includeLater?: boolean;
}

type Confirm = (
  manager: EntityManager,
  plan: UndoPlan<InterventionRow>,
  chronicle: { id: number; name: string; contentHash: string | null },
) => Promise<void>;

/** Annule des interventions de l'IA, la dernière d'abord (voir `undo-plan.ts`). */
@Injectable()
export class Undoer {
  constructor(
    private readonly db: McpDb,
    private readonly chronicles: OwnedChronicles,
    private readonly interventions: Interventions,
    private readonly confirmations: Confirmations,
    private readonly restorer: Restorer,
  ) {}

  /** Pour l'outil `undo`. */
  async undo(
    ctx: McpCallContext,
    request: UndoRequest & { confirmationTicket?: string },
  ): Promise<UndoOutcome> {
    const { tool, chronicleId } = request;
    return this.confirmations.guard(ctx, () =>
      this.db.write([chronicleId], async (manager) => {
        await this.db.assertEnabled(manager, ctx);
        await this.interventions.assertWithinLimits(manager, ctx.userId, {
          writes: 1,
        });
        return this.run(manager, ctx, request, (tx, plan, chronicle) =>
          this.confirmations.require(tx, ctx, {
            tool,
            targets: [{ chronicleId, contentHash: chronicle.contentHash }],
            operation: {
              target: plan.target.id,
              later: plan.later.map(({ id }) => id),
            },
            ticket: request.confirmationTicket,
            sayToUser: question(plan, chronicle.name),
          }),
        );
      }),
    );
  }

  /**
   * Pour les écrans d'ActoGraph : l'utilisateur annule lui-même. Ni ticket, ni
   * plafond, ni fonction activée : couper l'accès de l'IA ne doit pas empêcher
   * de défaire ce qu'elle a fait. Un travail fait à la main depuis est défait
   * aussi, sans question : la réponse le dit, et l'annulation s'annule.
   */
  async undoAsUser(
    userId: UserId,
    interventionId: number,
    options: { includeLater?: boolean } = {},
  ): Promise<UndoOutcome> {
    return this.db.write([], async (manager) => {
      await lockObservationOwner(manager, userId);
      const row = await this.interventions.find(
        manager,
        userId,
        interventionId,
      );
      if (!row) throw unknownIntervention();
      return this.run(
        manager,
        { userId, door: row.door, clientName: 'ActoGraph' },
        {
          tool: 'undo',
          chronicleId: row.observationId,
          toInterventionId: interventionId,
          includeLater: options.includeLater,
        },
      );
    });
  }

  private async run(
    manager: EntityManager,
    actor: Actor,
    request: UndoRequest,
    confirm?: Confirm,
  ): Promise<UndoOutcome> {
    const { userId, door } = actor;
    const { tool, chronicleId, toInterventionId } = request;
    const current = withReadings(
      await this.chronicles.load(manager, userId, chronicleId, {
        readings: true,
        lock: true,
        includeDeleted: true,
      }),
    );
    const rows = await this.interventions.ofChronicles(manager, userId, [
      chronicleId,
    ]);
    const last = rows[rows.length - 1];
    if (current.deletedAt && !(last && last.contentHashAfter === null)) {
      // Supprimée à la main : l'IA ne doit pas même apprendre qu'elle existe.
      // Sans `includeDeleted`, le chargeur refuse avec son message habituel.
      await this.chronicles.load(manager, userId, chronicleId);
    }
    if (!last) {
      throw new McpToolError(
        'NOTHING_TO_UNDO',
        'No AI assistant has changed this chronicle recently, so there is nothing to undo. Changes made by the user in ActoGraph cannot be undone here.',
      );
    }
    if (!current.deletedAt) {
      await assertNotRecording(manager, current, last.contentHashAfter);
    }
    const hash = current.deletedAt ? null : chronicleHash(current);
    const plan = planUndo(rows, hash, toInterventionId);
    if (!plan) {
      if (toInterventionId === undefined) {
        throw new McpToolError(
          'NOTHING_TO_UNDO',
          'Every recent AI change to this chronicle is already undone. To redo one, call undo with "toInterventionId" set to the undo itself; call history to find it.',
        );
      }
      if (!rows.some(({ id }) => id === toInterventionId)) {
        throw unknownIntervention();
      }
      throw new McpToolError(
        'ALREADY_UNDONE',
        'This intervention is already undone. Call history to see which ones are still in effect.',
      );
    }
    if (!plan.available) {
      throw new McpToolError(
        'UNDO_EXPIRED',
        'ActoGraph no longer keeps the state before this intervention, so it cannot be undone. Call history to see which ones still can.',
      );
    }
    if (plan.later.length && !request.includeLater) {
      throw new McpToolError(
        'LATER_INTERVENTIONS',
        `Undoing this intervention would also revert ${plan.later.length} more recent one(s), listed in "details.alsoReverted". Nothing was changed. Tell the user what would be lost; if they agree, call again with "includeLater": true.`,
        {
          alsoReverted: plan.later.map(({ id, summary, createdAt }) => ({
            id: formatInterventionId(door, id),
            summary,
            at: new Date(createdAt).toISOString(),
          })),
        },
      );
    }
    if (plan.toTrash && current.deletedAt) {
      throw new McpToolError(
        'ALREADY_IN_TRASH',
        'This chronicle is already in the trash. Nothing was changed.',
      );
    }
    if (plan.needsConfirmation) {
      await confirm?.(manager, plan, {
        id: chronicleId,
        name: current.name,
        contentHash: hash,
      });
    }
    if (current.deletedAt) await assertQuota(manager, userId);

    const { target, later } = plan;
    const snapshot = plan.toTrash
      ? null
      : await this.interventions.snapshot(manager, userId, target.id);
    const interventionId = await this.interventions.record(manager, actor, {
      chronicleId,
      tool,
      kind: 'undo',
      summary:
        target.kind === 'undo'
          ? 'Redid what had been undone'
          : `Undid: ${target.summary}`,
      before: current.deletedAt ? null : current,
      undoTarget: target.id,
    });
    if (snapshot) await this.restorer.restore(manager, current, snapshot);
    else await moveToTrash(manager, chronicleId);
    const after = snapshot
      ? withReadings(
          await this.chronicles.load(manager, userId, chronicleId, {
            readings: true,
          }),
        )
      : null;
    await this.interventions.complete(manager, interventionId, after);
    await this.interventions.refreshStatuses(manager, userId, chronicleId);
    await this.interventions.prune(manager, userId, {
      chronicleIds: [chronicleId],
      interventionIds: [interventionId],
      strict: false,
    });
    return {
      chronicleId,
      name: after?.name ?? current.name,
      interventionId,
      reverted: [...later, target],
      state: after ? 'active' : 'trash',
      overwroteManualWork: plan.overwritesManualWork,
    };
  }
}

/** Même réponse pour une intervention absente et pour celle d'un autre compte. */
const unknownIntervention = () =>
  new McpToolError(
    'NOT_FOUND',
    'No intervention with this id on this chronicle. Call history to get the current ids.',
  );

function question(plan: UndoPlan<InterventionRow>, name: string): string {
  const days = writeLimit('retentionDays');
  const what = plan.toTrash
    ? `Move ${quoteName(name)} to the trash?`
    : `Bring ${quoteName(
        name,
      )} back to its state before the AI's change of ${new Date(
        plan.target.createdAt,
      ).toISOString()}?`;
  const loss = plan.overwritesManualWork
    ? ' It was changed by hand since: those changes would be undone too.'
    : '';
  return `${what}${loss} You can ask to go back for ${days} days.`;
}
