import { lockObservationOwner } from '@core/observations/services/observation-quota';
import { resolveChronicleType } from '@actograph/core';
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { UserId } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { formatInterventionId } from '../../contracts/ids';
import {
  ChronicleSnapshotV1,
  sameDisplay,
  withDisplayOf,
} from '../../contracts/snapshot';
import type { McpCallContext } from '../../contracts/tool';
import { McpDb } from '../../db/mcp-db';
import { OwnedChronicles } from '../owned-chronicles';
import { assertQuota } from './chronicle-writer';
import { Confirmations, describeSurvival, quoteName } from './confirmations';
import type { Survival } from './emptying';
import { Actor, InterventionRow, Interventions } from './interventions';
import { writeLimit } from './limits';
import { assertNotRecording } from './recording';
import { Restorer } from './restorer';
import {
  chronicleHash,
  LoadedChronicle,
  toSnapshot,
  withReadings,
} from './snapshot-codec';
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
  /**
   * Les couleurs et la vue sont revenues en arrière avec le contenu. Faux aussi
   * quand l'affichage actuel a été gardé, ou n'avait pas changé.
   */
  displayChangesReverted: boolean;
  /** Interventions plus anciennes qui ne peuvent plus être annulées. */
  evicted: number;
}

/** Réponse à l'outil : `replayed`, un nouvel essai qui n'a rien défait de plus. */
export interface AssistantUndoOutcome {
  chronicleId: number;
  interventionId: number;
  evicted: number;
  /** Null : la réponse de la première fois n'est plus gardée. */
  done: Omit<UndoOutcome, 'chronicleId' | 'interventionId' | 'evicted'> | null;
  replayed: boolean;
  /** Envoi rejoué, dont l'annulation a été annulée depuis. */
  undone: boolean;
}

interface UndoRequest {
  tool: string;
  chronicleId: number;
  toInterventionId?: number;
  includeLater?: boolean;
  requestId?: string;
  /** Tous les arguments de l'appel, avec `requestId`. */
  input?: object;
}

type Confirm = (
  manager: EntityManager,
  plan: UndoPlan<InterventionRow>,
  chronicle: { id: number; name: string; contentHash: string | null },
  /** Ce qui resterait, quand revenir en arrière vide la chronique. */
  emptied?: Survival,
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
  ): Promise<AssistantUndoOutcome> {
    const { tool, chronicleId } = request;
    return this.confirmations.guard(ctx, () =>
      this.db.write([chronicleId], async (manager) => {
        await this.db.assertEnabled(manager, ctx);
        // Avant tout : un nouvel essai après une coupure irait un pas plus loin.
        const replay = await this.interventions.replay(
          manager,
          ctx.userId,
          request,
        );
        if (replay) {
          return {
            chronicleId,
            interventionId: replay.interventionId,
            evicted: 0,
            done: replay.result as AssistantUndoOutcome['done'],
            replayed: true,
            undone: replay.undone,
          };
        }
        await this.interventions.assertWithinLimits(manager, ctx.userId, {
          writes: 1,
        });
        const confirm: Confirm = (tx, plan, chronicle, emptied) =>
          this.confirmations.require(tx, ctx, {
            tool,
            targets: [{ chronicleId, contentHash: chronicle.contentHash }],
            operation: {
              target: plan.target.id,
              later: plan.later.map(({ id }) => id),
            },
            ticket: request.confirmationTicket,
            sayToUser: question(plan, chronicle.name, emptied),
          });
        const { interventionId, evicted, ...done } = await this.run(
          manager,
          ctx,
          request,
          confirm,
        );
        return {
          chronicleId,
          interventionId,
          evicted,
          done,
          replayed: false,
          undone: false,
        };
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
    const plan = planUndo(rows, hash, toInterventionId, {
      clientName: actor.clientName,
      now: Date.now(),
    });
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
    const { target, later } = plan;
    const snapshot = plan.toTrash
      ? null
      : await this.interventions.snapshot(manager, userId, target.id);
    // Revenir en arrière peut vider une chronique autant qu'une suppression :
    // défaire, bien après, les ajouts qui l'ont remplie. Même règle, même
    // accord. Une annulation faite par l'utilisateur dans ActoGraph n'en
    // demande pas.
    const emptied =
      confirm && snapshot && !current.deletedAt
        ? await this.confirmations.emptied(manager, userId, current, snapshot)
        : undefined;
    if (plan.needsConfirmation || emptied) {
      await confirm?.(
        manager,
        plan,
        { id: chronicleId, name: current.name, contentHash: hash },
        emptied?.survival,
      );
    }
    if (current.deletedAt) await assertQuota(manager, userId);

    // Rien de ce qui est défait n'avait touché à l'affichage : celui que
    // l'utilisateur a réglé depuis n'a pas à disparaître avec.
    const keptDisplay =
      !!snapshot &&
      !current.deletedAt &&
      [target, ...later].every(leavesDisplay) &&
      sameType(current, snapshot);
    const displayChangesReverted =
      !!snapshot &&
      !current.deletedAt &&
      !keptDisplay &&
      !sameDisplay(toSnapshot(current), snapshot);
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
      requestId: request.requestId,
      input: request.input,
      keptDisplay,
      // Seul chemin de retour vers ce que l'utilisateur avait fait ensuite.
      pinned: plan.overwritesManualWork || plan.toTrash || !!emptied,
    });
    if (snapshot) {
      await this.restorer.restore(
        manager,
        current,
        keptDisplay ? withDisplayOf(snapshot, toSnapshot(current)) : snapshot,
      );
    } else await moveToTrash(manager, chronicleId);
    const after = snapshot
      ? withReadings(
          await this.chronicles.load(manager, userId, chronicleId, {
            readings: true,
          }),
        )
      : null;
    const done = {
      name: after?.name ?? current.name,
      reverted: [...later, target],
      state: after ? ('active' as const) : ('trash' as const),
      overwroteManualWork: plan.overwritesManualWork,
      displayChangesReverted,
    };
    await this.interventions.complete(manager, interventionId, after, {
      ...(request.requestId !== undefined && { result: done }),
    });
    await this.interventions.refreshStatuses(manager, userId, chronicleId);
    const evicted = await this.interventions.prune(manager, userId, {
      chronicleIds: [chronicleId],
      interventionIds: [interventionId],
      strict: false,
    });
    return { chronicleId, interventionId, evicted, ...done };
  }
}

/**
 * Outils qui ne changent que le contenu, sauf un changement de type ou les
 * réglages du graphe (`touchedDisplay`).
 */
const CONTENT_TOOLS: ReadonlySet<string> = new Set([
  'add_readings',
  'edit_readings',
  'edit_chronicle',
]);

/** Dans le doute, faux : l'affichage revient alors avec le reste, et on le dit. */
const leavesDisplay = (row: InterventionRow): boolean =>
  row.kind === 'undo'
    ? row.keptDisplay
    : row.kind === 'modify' &&
      CONTENT_TOOLS.has(row.tool) &&
      !row.touchedDisplay;

/** Un type a ses propres réglages d'affichage : ils vont avec lui. */
function sameType(
  current: LoadedChronicle,
  { observation }: ChronicleSnapshotV1,
): boolean {
  const mode = observation.mode as LoadedChronicle['mode'] | null;
  return (
    (mode ?? 'calendar') === current.mode &&
    current.chronicleType ===
      resolveChronicleType({
        mode,
        meta: observation.meta,
        videoPath: current.hasVideo ? 'video' : null,
      })
  );
}

/** Même réponse pour une intervention absente et pour celle d'un autre compte. */
const unknownIntervention = () =>
  new McpToolError(
    'NOT_FOUND',
    'No intervention with this id on this chronicle. Call history to get the current ids.',
  );

function question(
  plan: UndoPlan<InterventionRow>,
  name: string,
  emptied?: Survival,
): string {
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
  const removal = emptied
    ? ` This removes most of its content. ${describeSurvival(
        emptied,
        'It had',
      )}`
    : '';
  return `${what}${loss}${removal} You can ask to go back for ${days} days.`;
}
