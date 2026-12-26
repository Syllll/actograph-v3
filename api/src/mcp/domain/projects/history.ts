import { lockObservationOwner } from '@core/observations/services/observation-quota';
import { Injectable } from '@nestjs/common';
import { EntityManager, In, MoreThanOrEqual } from 'typeorm';
import { toUserId, UserId } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import {
  formatProjectChange,
  formatProjectId,
  parseProjectChange,
  parseProjectId,
} from '../../contracts/ids';
import {
  McpInterventionKind,
  McpInterventionView,
} from '../../contracts/settings-api';
import { McpCallContext } from '../../contracts/tool';
import { McpProjectIntervention as Change } from '../../db/entities/mcp-project-intervention.entity';
import { McpDb } from '../../db/mcp-db';
import { OwnedChronicles } from '../owned-chronicles';
import { Confirmations, quoteName } from '../write/confirmations';
import { Actor, Interventions } from '../write/interventions';
import { DAY, writeLimit } from '../write/limits';
import { requestHash } from '../write/request-hash';
import { pack, unpack } from '../write/snapshot-codec';
import { activePath, planUndo } from '../write/undo-plan';
import { describeEvicted } from '../write/write-report';
import {
  fingerprint,
  missing,
  projectFailure,
  projectSnapshot,
  restoreProject,
  Snapshot,
} from './storage';

type Answer = Record<string, unknown>;
interface Saved {
  before: Snapshot;
  result?: Answer;
}
interface Request {
  requestId?: string;
  confirmationTicket?: string;
}
interface Undo extends Request {
  projectId: string;
  toInterventionId?: string;
  includeLater?: boolean;
}
const recent = () =>
  MoreThanOrEqual(Date.now() - DAY * writeLimit('retentionDays'));
const historyRow = (row: Change, dropped: Set<number>) => ({
  ...row,
  hasSnapshot: row.contentHashBefore !== null && !dropped.has(row.id),
});
const status = (row: Change) =>
  row.undoneAt === null ? ('done' as const) : ('undone' as const);
const unavailable = () =>
  new McpToolError(
    'NOT_FOUND',
    'No such project intervention. Call history first.',
  );

@Injectable()
export class ProjectHistory {
  constructor(
    private db: McpDb,
    private chronicles: OwnedChronicles,
    private journal: Interventions,
    private confirmations: Confirmations,
  ) {}

  async replay(
    m: EntityManager,
    ctx: McpCallContext,
    tool: string,
    input: Request,
  ) {
    const { requestId } = input;
    if (requestId === undefined) return null;
    await this.journal.replay(m, ctx.userId, {
      requestId,
      tool,
      input,
      project: true,
    });
    const row = await m
      .createQueryBuilder(Change, 'p')
      .addSelect('p.snapshot')
      .where('p."userId" = :uid AND p."requestId" = :requestId', {
        uid: ctx.userId,
        requestId,
      })
      .getOne();
    if (!row) return null;
    if (
      row.tool !== tool ||
      row.requestHash !== requestHash(input) ||
      row.door !== ctx.door
    )
      throw new McpToolError(
        'REQUEST_ID_REUSED',
        'Use a new requestId for a different change.',
      );
    return {
      ...(row.snapshot ? (await unpack<Saved>(row.snapshot)).result : {}),
      interventionId: formatProjectChange(ctx.door, row.id),
      replayed: true,
      undone: !!row.undoneAt,
    };
  }

  async record(
    m: EntityManager,
    actor: Actor,
    tool: string,
    input: Request,
    projectId: number,
    kind: McpInterventionKind,
    summary: string,
    before: Snapshot,
    result: Answer,
    undoTarget?: number,
  ) {
    const { userId, clientName, door } = actor;
    const after = await projectSnapshot(m, userId, projectId);
    const { requestId } = input;
    const row = await m.save(
      Change,
      m.create(Change, {
        userId,
        clientName,
        door,
        projectId,
        tool,
        kind,
        summary,
        name: after?.name ?? before?.name,
        requestId,
        requestHash: requestId ? requestHash(input) : null,
        undoTarget,
        contentHashBefore: fingerprint(before),
        contentHashAfter: fingerprint(after),
        createdAt: Date.now(),
        snapshot: await pack({ before, ...(requestId && { result }) }),
      }),
    );
    if (undoTarget) {
      const rows = await this.rows(m, userId, [projectId]);
      const path = new Set(activePath(rows).map((x) => x.id));
      for (const active of [true, false]) {
        const ids = rows
          .filter(
            (x) =>
              path.has(x.id) === active && (x.undoneAt === null) !== active,
          )
          .map((x) => x.id);
        if (ids.length)
          await m.update(
            Change,
            { userId, id: In(ids) },
            { undoneAt: active ? null : Date.now() },
          );
      }
    }
    const lost = await this.journal.prune(m, userId, {
      chronicleIds: [],
      interventionIds: [],
      projectInterventionIds: [row.id],
      strict: kind !== 'undo',
    });
    return { id: row.id, lost };
  }

  private async rows(
    m: EntityManager,
    userId: UserId,
    ids: number[],
    cutoff = recent(),
  ) {
    const found = await m.find(Change, {
      where: { userId, projectId: In(ids), createdAt: cutoff },
      order: { id: 'ASC' },
    });
    // The retention emptied these snapshots.
    const dropped = new Set(
      found.length
        ? (
            await m
              .createQueryBuilder(Change, 'p')
              .select('p.id', 'id')
              .where(
                'p."userId" = :userId AND p."projectId" IN (:...ids) AND p."createdAt" >= :since AND LENGTH(p.snapshot) = 0',
                { userId, ids, since: found[0].createdAt },
              )
              .getRawMany<{ id: number | string }>()
          ).map((x) => Number(x.id))
        : [],
    );
    return found.map((row) => historyRow(row, dropped));
  }

  /** L'API de préférences emploie des numéros signés pour distinguer les deux journaux. */
  async list(user: UserId, limit: number, projectId?: number) {
    const userId = toUserId(user);
    return this.db.read(async (m) => {
      const cutoff = recent();
      const latest = await m.find(Change, {
        where: {
          userId,
          createdAt: cutoff,
          ...(projectId !== undefined && { projectId }),
        },
        order: { id: 'DESC' },
        take: limit,
      });
      const ids = [...new Set(latest.map((x) => x.projectId))];
      if (
        !ids.length &&
        projectId !== undefined &&
        !(await projectSnapshot(m, userId, projectId))
      )
        throw missing();
      const rows = await this.rows(m, userId, ids, cutoff);
      const found = [];
      for (const id of ids) {
        const own = rows.filter((x) => x.projectId === id);
        const current = await projectSnapshot(m, userId, id);
        if (!current && own[own.length - 1].contentHashAfter !== null) {
          if (projectId !== undefined) throw missing();
          continue;
        }
        const hash = fingerprint(current);
        for (const row of latest.filter((x) => x.projectId === id)) {
          const plan = planUndo(own, hash, row.id);
          const view: McpInterventionView = {
            id: -row.id,
            projectId: id,
            projectName: current?.name ?? row.name,
            observationName: null,
            door: row.door,
            clientName: row.clientName,
            tool: row.tool,
            kind: row.kind,
            summary: row.summary,
            status: status(row),
            createdAt: row.createdAt,
            undoneAt: row.undoneAt,
            canUndo: !!plan?.available && !plan.later.length,
          };
          found.push({ row, view, plan });
        }
      }
      return found.sort((a, b) => b.row.id - a.row.id);
    });
  }

  async assistant(ctx: McpCallContext, input: Undo) {
    const id = parseProjectId(ctx.door, input.projectId);
    const target =
      input.toInterventionId === undefined
        ? undefined
        : parseProjectChange(ctx.door, input.toInterventionId);
    return this.confirmations
      .guard(ctx, () =>
        this.db.write([], async (m) => {
          await this.db.assertEnabled(m, ctx);
          const replay = await this.replay(m, ctx, 'undo', input);
          if (replay) return replay;
          await this.journal.assertWithinLimits(m, ctx.userId, { writes: 1 });
          const { change, result } = await this.undo(
            m,
            ctx,
            id,
            target,
            input,
            ctx,
          );
          return {
            ...result,
            interventionId: formatProjectChange(ctx.door, change.id),
            ...(change.lost && { warnings: describeEvicted(change.lost) }),
          };
        }),
      )
      .catch(projectFailure);
  }

  async user(
    userId: UserId,
    target: number,
    options: { includeLater?: boolean; projectConfirmation?: string },
  ) {
    return this.db
      .write([], async (m) => {
        await lockObservationOwner(m, userId);
        const row = await m.findOneBy(Change, {
          userId,
          id: target,
          createdAt: recent(),
        });
        if (!row) throw unavailable();
        const { change, result, reverted } = await this.undo(
          m,
          { userId, door: row.door, clientName: 'ActoGraph' },
          row.projectId,
          target,
          options,
        );
        return {
          interventionId: -change.id,
          projectId: row.projectId,
          observationName: result.name,
          state: result.inTrash ? ('trash' as const) : ('active' as const),
          overwroteManualWork: result.overwroteManualWork,
          displayChangesReverted: false,
          reverted: reverted.map(({ id, summary, createdAt }) => ({
            id: -id,
            summary,
            createdAt,
          })),
        };
      })
      .catch(projectFailure);
  }

  private async undo(
    m: EntityManager,
    actor: Actor,
    id: number,
    target: number | undefined,
    input: Request & { includeLater?: boolean; projectConfirmation?: string },
    ctx?: McpCallContext,
  ) {
    const { userId, door } = actor;
    const rows = await this.rows(m, userId, [id]);
    const before = await projectSnapshot(m, userId, id);
    if (!before && rows[rows.length - 1]?.contentHashAfter !== null)
      throw missing();
    const plan = planUndo(rows, fingerprint(before), target);
    if (!plan) {
      if (target !== undefined && !rows.some((x) => x.id === target))
        throw unavailable();
      throw new McpToolError(
        target ? 'ALREADY_UNDONE' : 'NOTHING_TO_UNDO',
        'No active project change to undo. Call history.',
      );
    }
    if (!plan.available)
      throw new McpToolError(
        'UNDO_EXPIRED',
        'ActoGraph no longer keeps the state before this project change, so it cannot be undone. Call history to see which ones still can.',
      );
    const { later, toTrash, overwritesManualWork } = plan;
    if (toTrash && !before)
      throw new McpToolError(
        'ALREADY_IN_TRASH',
        'The project is already deleted.',
      );
    const describe = (x: Change) => ({
      id: formatProjectChange(door, x.id),
      summary: x.summary,
      at: new Date(x.createdAt).toISOString(),
    });
    if (ctx && later.length && !input.includeLater)
      throw new McpToolError(
        'LATER_INTERVENTIONS',
        'This would undo later changes too. Review them before sending includeLater:true.',
        { alsoReverted: later.map(describe) },
      );
    const saved = await m.findOneOrFail(Change, {
      select: { snapshot: true },
      where: { userId, projectId: id, id: plan.target.id },
    });
    const restore = (await unpack<Saved>(saved.snapshot)).before;
    const name = restore?.name ?? plan.target.name;
    if (ctx && plan.needsConfirmation) {
      await this.confirmations.require(m, ctx, {
        tool: 'undo',
        targets: [],
        operation: {
          projectId: id,
          revision: before?.revision,
          target: plan.target.id,
          later: later.map((x) => x.id),
        },
        ticket: input.confirmationTicket,
        sayToUser: `${toTrash ? 'Delete' : 'Revert'} project ${quoteName(
          before?.name ?? name,
        )}? All chronicles will be kept.${
          overwritesManualWork ? ' This will undo changes made by hand.' : ''
        }`,
      });
    }
    if (!ctx && (overwritesManualWork || toTrash || later.length)) {
      const projectConfirmation = requestHash({
        id,
        target,
        revision: before?.revision,
        last: rows[rows.length - 1].id,
      });
      if (input.projectConfirmation !== projectConfirmation)
        throw new McpToolError(
          toTrash ? 'PROJECT_REMOVE' : 'PROJECT_CONFIRM',
          'Confirm the loss of project changes.',
          { projectConfirmation },
        );
    }
    await restoreProject(m, this.chronicles, userId, id, before, restore);
    const reverted = [...later, plan.target];
    const result = {
      status: 'done',
      projectId: formatProjectId(door, id),
      name,
      inTrash: toTrash,
      overwroteManualWork: overwritesManualWork,
      reverted: reverted.map(describe),
    };
    const change = await this.record(
      m,
      actor,
      'undo',
      input,
      id,
      'undo',
      `Undid: ${plan.target.summary}`,
      before,
      result,
      plan.target.id,
    );
    return { change, result, reverted };
  }
}
