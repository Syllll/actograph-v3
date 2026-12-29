import { McpProjectIntervention } from '../../db/entities/mcp-project-intervention.entity';
import { Injectable } from '@nestjs/common';
import { EntityManager, In, SelectQueryBuilder } from 'typeorm';
import type { Door, McpContext } from '../../contracts/context';
import { toUserId, UserId } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import type {
  McpInterventionKind,
  McpInterventionStatus,
  McpProtocolBasis,
} from '../../contracts/settings-api';
import type { ChronicleSnapshotV1 } from '../../contracts/snapshot';
import { McpIntervention } from '../../db/entities/mcp-intervention.entity';
import { ChronicleContent, contentOf, NO_CONTENT } from './emptying';
import { DAY, EMPTYING_WINDOW_MS, HOUR, writeLimit } from './limits';
import { requestHash } from './request-hash';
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
  protocolBasis?: McpProtocolBasis;
  status: McpInterventionStatus;
  pinned: boolean;
  createdAt: number;
  undoneAt: number | null;
  /** Une annulation qui a laissé l'affichage tel que l'utilisateur l'avait. */
  keptDisplay: boolean;
  /** Une modification qui a réglé l'affichage du graphe. */
  touchedDisplay: boolean;
}

/** Qui écrit : l'IA (contexte d'un outil), ou l'utilisateur dans l'application. */
export type Actor = Pick<McpContext, 'userId' | 'door' | 'clientName'>;

export interface NewIntervention {
  chronicleId: number;
  tool: string;
  kind: McpInterventionKind;
  summary: string;
  /** Ce que l'IA déclare du protocole qu'elle crée. */
  protocolBasis?: McpProtocolBasis;
  /** Null : la chronique n'existait pas, ou était à la corbeille. */
  before: LoadedChronicle | null;
  requestId?: string;
  /** Arguments de l'envoi : le même `requestId` avec d'autres est refusé. */
  input?: object;
  undoTarget?: number;
  /** Pour une annulation : l'affichage actuel a été gardé. */
  keptDisplay?: boolean;
  /** L'appel règle l'affichage du graphe : l'annuler le rend aussi. */
  touchesDisplay?: boolean;
  /** Photographie à garder toute la durée de rétention. */
  pinned?: boolean;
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
const UNDO_REQUEST = /(?:^|:)undo:(\d+):\d+(:content)?$/;
const DISPLAY_REQUEST = /(?:^|:)display:\d+:\d+$/;
const REQUEST_ID = /^[\w.-]{8,100}$/;

/**
 * Journal des écritures de l'IA. Toutes les méthodes s'exécutent dans la
 * transaction de l'appelant.
 *
 * Plusieurs informations n'ont pas de colonne à elles. `requestId` porte, les
 * unes après les autres, séparées par « : », que les clients ne peuvent pas
 * envoyer :
 * - pour un envoi muni d'un `requestId` : `<requestId>:<empreinte des arguments>` ;
 * - pour une annulation : `undo:<cible>:<instant>`, puis `:content` si elle a
 *   gardé l'affichage actuel ;
 * - pour une modification qui règle l'affichage du graphe :
 *   `display:<chronique>:<instant>`.
 * `summary` porte une phrase, sur une ligne, et sur la suivante la déclaration
 * `protocolBasis` en JSON, quand il y en a une (`packSummary`).
 * La réponse d'un envoi muni d'un `requestId` suit la photographie dans la même
 * colonne, après un point, absent de l'alphabet base64. L'empreinte n'y est pas :
 * elle doit survivre à la purge de la photographie.
 *
 * L'index unique ne garantit donc plus seul qu'un `requestId` ne sert qu'une
 * fois : `replay` le vérifie, sous le verrou du compte ou la file de SQLite.
 */
@Injectable()
export class Interventions {
  /**
   * Essais (`dryRun`) récents de chaque compte, sur le web : ils font tout le
   * travail d'une écriture sans laisser de ligne. En mémoire : le site n'a
   * qu'un processus, et un redémarrage qui les oublie est sans conséquence.
   */
  private readonly dryRuns = new Map<number, number[]>();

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
      await this.assertTrashedCreations(manager, userId, added.creations);
    }
  }

  /** Un essai compte dans le débit horaire du site comme une écriture. */
  noteDryRun({ userId, door }: Pick<McpContext, 'userId' | 'door'>): void {
    if (door !== 'web') return;
    this.dryRuns.set(userId, [...this.recentDryRuns(userId), Date.now()]);
  }

  private recentDryRuns(userId: number): number[] {
    const start = Date.now() - HOUR;
    const recent = (this.dryRuns.get(userId) ?? []).filter((at) => at > start);
    if (!recent.length) this.dryRuns.delete(userId);
    return recent;
  }

  /**
   * Une IA qui crée puis met à la corbeille en boucle remplirait le stockage
   * sans jamais atteindre le quota : ses créations encore à la corbeille
   * comptent dans le même plafond, jusqu'à leur effacement.
   */
  private async assertTrashedCreations(
    manager: EntityManager,
    userId: UserId,
    added: number,
  ): Promise<void> {
    const limit = writeLimit('creationsPerDay');
    const created = await this.owned(manager, userId)
      .select('i."observationId"', 'chronicleId')
      .addSelect('i.createdAt', 'createdAt')
      .andWhere('i.kind = :kind', { kind: 'create' })
      .getRawMany<{ chronicleId: number; createdAt: string | number }>();
    if (created.length + added <= limit) return;
    const lasts = await this.owned(manager, userId)
      .select('MAX(i.id)', 'id')
      .groupBy('i."observationId"')
      .getRawMany<{ id: number }>();
    const trashed = await this.owned(manager, userId)
      .select('i."observationId"', 'chronicleId')
      .andWhere('i.id IN (:...ids)', { ids: lasts.map(({ id }) => id) })
      .andWhere('i."contentHashAfter" IS NULL')
      .getRawMany<{ chronicleId: number }>();
    const inTrash = new Set(trashed.map(({ chronicleId }) => chronicleId));
    const start = Date.now() - DAY;
    const counted = created.filter(
      ({ chronicleId, createdAt }) =>
        Number(createdAt) > start || inTrash.has(chronicleId),
    ).length;
    if (counted + added <= limit) return;
    throw new McpToolError(
      'LIMIT_REACHED',
      `Limit reached: at most ${limit} chronicles created by AI assistants, counting those of the last 24 hours and those still in the trash. ActoGraph erases the latter ${writeLimit(
        'retentionDays',
      )} days after they were put there. Nothing was changed. Tell the user.`,
      { limit },
    );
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
      .limit(limit);
    if (kind) query.andWhere('i.kind = :kind', { kind });
    const written = await query.getRawMany<{ createdAt: string | number }>();
    const projects = manager
      .createQueryBuilder(McpProjectIntervention, 'p')
      .select('p.createdAt', 'at')
      .where('p."userId" = :userId AND p."createdAt" > :start', {
        userId,
        start: Date.now() - period,
      })
      .orderBy('p.id', 'DESC')
      .limit(limit);
    if (kind) projects.andWhere('p.kind = :kind', { kind });
    const times = [
      ...(await projects.getRawMany()).map((row) => Number(row.at)),
      ...written.map(({ createdAt }) => Number(createdAt)),
      ...(kind ? [] : this.recentDryRuns(userId)),
    ].sort((a, b) => b - a);
    // Celle dont la sortie de la fenêtre libérera assez de place.
    const blocking = times[limit - added];
    if (blocking === undefined) return;
    const retryAt = new Date(blocking + period).toISOString();
    throw new McpToolError(
      'LIMIT_REACHED',
      `Limit reached: at most ${limit} ${what} through AI assistants per ${per}. Nothing was changed. Retry after ${retryAt}. Tell the user, and group changes into fewer calls: one call can carry many rows.`,
      { limit, retryAt },
    );
  }

  /**
   * Retrouve un envoi déjà traité. Le même identifiant pour un autre outil, une
   * autre chronique ou d'autres arguments est une erreur de l'IA : lui répondre
   * « déjà fait » lui ferait croire que ce nouvel envoi a eu lieu.
   */
  async replay(
    manager: EntityManager,
    userId: UserId,
    request: {
      requestId?: string;
      input?: object;
      tool: string;
      chronicleId?: number;
      project?: boolean;
    },
  ): Promise<Replay | null> {
    const { requestId, input, tool, chronicleId } = request;
    if (requestId === undefined) return null;
    if (!REQUEST_ID.test(requestId)) {
      throw new McpToolError(
        'INVALID_REQUEST_ID',
        '"requestId" must be 8 to 100 letters, digits, "-", "_" or "." and unique for each new change, for example a UUID. Reuse it only to retry the very same call.',
        { field: 'requestId' },
      );
    }
    const row = await this.owned(manager, userId)
      .andWhere(`substr(i."requestId", 1, ${requestId.length + 1}) = :own`, {
        own: `${requestId}:`,
      })
      .getOne();
    if (
      !row &&
      (request.project ||
        !(await manager.countBy(McpProjectIntervention, { userId, requestId })))
    )
      return null;
    if (
      !row ||
      request.project ||
      row.requestId?.split(':')[1] !== requestHash(input) ||
      row.tool !== tool ||
      (chronicleId !== undefined && row.observationId !== chronicleId)
    ) {
      throw new McpToolError(
        'REQUEST_ID_REUSED',
        'This "requestId" was already used for a different change. Nothing was changed by this call. Use one new "requestId" per distinct request: send this one again with a new "requestId".',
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
    const { chronicleId, before, undoTarget, requestId } = intervention;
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
      summary: packSummary(intervention.summary, intervention.protocolBasis),
      requestId:
        [
          ...(requestId === undefined
            ? []
            : [requestId, requestHash(intervention.input)]),
          ...(undoTarget === undefined ? [] : ['undo', undoTarget, createdAt]),
          ...(intervention.keptDisplay ? ['content'] : []),
          ...(intervention.touchesDisplay
            ? ['display', chronicleId, createdAt]
            : []),
        ].join(':') || null,
      snapshot: before && (await pack(toSnapshot(before))),
      contentHashBefore: before && chronicleHash(before),
      status: 'done',
      pinned:
        before !== null &&
        (intervention.pinned ||
          !(await this.hasSnapshotToday(
            manager,
            userId,
            chronicleId,
            createdAt,
          ))),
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
    options: {
      summary?: string;
      protocolBasis?: McpProtocolBasis;
      result?: unknown;
    } = {},
  ): Promise<string | null> {
    const contentHashAfter = after && chronicleHash(after);
    await manager.update(
      McpIntervention,
      { id },
      {
        contentHashAfter,
        ...(options.summary !== undefined && {
          summary: packSummary(options.summary, options.protocolBasis),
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
   * États auxquels comparer une chronique qu'une écriture vide : ceux d'avant
   * les interventions de l'IA des 30 dernières minutes.
   *
   * Un travail fait à la main entre deux interventions compte aussi. On rend
   * donc deux états : avant la première intervention de la fenêtre, et avant la
   * dernière suite d'interventions sans travail manuel. `interventionId` : celle
   * dont la photographie porte cet état.
   */
  async emptyingBaselines(
    manager: EntityManager,
    userId: UserId,
    before: LoadedChronicle,
  ): Promise<Array<{ content: ChronicleContent; interventionId?: number }>> {
    const rows = (await this.ofChronicles(manager, userId, [before.id])).filter(
      // L'intervention en cours est enregistrée, pas encore terminée.
      (row) => row.kind === 'delete' || row.contentHashAfter !== null,
    );
    const start = Date.now() - EMPTYING_WINDOW_MS;
    const recent = rows.filter((row) => row.createdAt > start);
    const now = { content: contentOf(before) };
    if (!recent.length) return [now];

    let run: InterventionRow | undefined;
    let hash: string | null = chronicleHash(before);
    for (const row of [...recent].reverse()) {
      if (hash === null || row.contentHashAfter !== hash) break;
      run = row;
      hash = row.contentHashBefore;
    }
    const stateBefore = async (row: InterventionRow) => {
      if (row.kind === 'create') return [{ content: NO_CONTENT }];
      const available = rows.filter((other) => other.hasSnapshot);
      // Retour de corbeille : la précédente. Photographie purgée : aussi la
      // suivante, qui a vu le travail fait à la main entre les deux.
      const sources = [
        available.filter(({ id }) => id <= row.id).pop(),
        ...(row.hasSnapshot || row.contentHashBefore === null
          ? []
          : [available.find(({ id }) => id > row.id)]),
      ];
      const found = [];
      for (const source of sources) {
        const snapshot =
          source && (await this.snapshot(manager, userId, source.id));
        if (!snapshot) continue;
        found.push({ content: contentOf(snapshot), interventionId: source.id });
      }
      return found.length ? found : [now];
    };
    const first = await stateBefore(recent[0]);
    if (run?.id === recent[0].id) return first;
    return [...first, ...(run ? await stateBefore(run) : [now])];
  }

  /**
   * Épingle l'intervention en cours, et celle qui porte l'état de départ : de
   * petites suppressions peuvent avoir précédé celle qui a demandé l'accord.
   */
  async pinForUndo(
    manager: EntityManager,
    userId: UserId,
    chronicleId: number,
    baselineId?: number,
  ): Promise<void> {
    const [last] = await this.latest(manager, userId, {
      chronicleIds: [chronicleId],
      limit: 1,
    });
    const ids = [last?.id, baselineId].filter(
      (id): id is number => id !== undefined,
    );
    if (!ids.length) return;
    await manager.update(McpIntervention, { id: In(ids) }, { pinned: true });
  }

  /**
   * Rétention. Pendant 30 jours sont gardées, pour chaque chronique :
   * - les photographies épinglées, hors compte : la première de la journée, et
   *   celles d'avant une suppression ou une action confirmée. Une rafale de
   *   petites écritures ne les chasse pas ;
   * - celles des 30 dernières interventions encore en vigueur ;
   * - à part, celles de 30 annulations ou interventions défaites, pour refaire.
   *   Remonter pas à pas n'use donc pas l'historique qu'on remonte.
   *
   * Quand la place du compte manque, ces dernières partent d'abord, puis les
   * plus anciennes en vigueur. Une photographie épinglée ne part jamais : c'est
   * l'écriture qui est refusée.
   *
   * `keep` : les interventions en cours. `strict: false` pour une annulation,
   * qui ne doit jamais être refusée faute de place. Rend le nombre
   * d'interventions en vigueur qui ne peuvent plus être annulées : à dire à l'IA.
   */
  async prune(
    manager: EntityManager,
    userId: UserId,
    keep: {
      chronicleIds: number[];
      interventionIds: number[];
      /** Project interventions in progress. */
      projectInterventionIds?: number[];
      strict: boolean;
    },
  ): Promise<number> {
    const expired = Date.now() - writeLimit('retentionDays') * DAY;
    await manager
      .createQueryBuilder()
      .delete()
      .from(McpIntervention)
      .where('"userId" = :userId', { userId: toUserId(userId) })
      .andWhere('"createdAt" < :expired', { expired })
      // Seule trace qu'une chronique a été mise à la corbeille par l'IA :
      // `RetentionJob` s'en sert pour l'effacer, puis la retire.
      .andWhere('"contentHashAfter" IS NOT NULL')
      .execute();

    const perChronicle = writeLimit('snapshotsPerChronicle');
    const surplus: InterventionRow[] = [];
    const { active, spare } = this.byUse(
      await this.ofChronicles(manager, userId, keep.chronicleIds),
    );
    for (const chronicleId of keep.chronicleIds) {
      for (const pool of [active, spare]) {
        surplus.push(
          ...pool
            .filter((row) => row.observationId === chronicleId && !row.pinned)
            .slice(0, -perChronicle),
        );
      }
    }
    await this.dropSnapshots(manager, surplus);
    const lost =
      surplus.filter((row) => active.includes(row)).length +
      (await this.pruneProjects(
        manager,
        userId,
        keep.projectInterventionIds ?? [],
        expired,
      ));

    const projects = await manager
      .createQueryBuilder(McpProjectIntervention, 'p')
      .select('SUM(LENGTH(p.snapshot))', 'size')
      .where('p."userId" = :userId AND p."createdAt" >= :expired', {
        userId,
        expired,
      })
      .getRawOne();
    const budget =
      writeLimit('snapshotBytesPerUser') - Number(projects?.size ?? 0);
    const stored = await this.owned(manager, userId)
      .select('i.id', 'id')
      .addSelect('i."observationId"', 'observationId')
      .addSelect('i.createdAt', 'createdAt')
      .addSelect('LENGTH(i.snapshot)', 'size')
      .andWhere('i.snapshot IS NOT NULL')
      .orderBy('i.id', 'ASC')
      .getRawMany();
    let total = stored.reduce((sum, row) => sum + Number(row.size), 0);
    if (total <= budget) return lost;
    const sizes = new Map<number, number>(
      stored.map((row) => [row.id, Number(row.size)]),
    );
    const kept = new Set(keep.interventionIds);
    const all = this.byUse(
      await this.ofChronicles(manager, userId, [
        ...new Set<number>(stored.map((row) => row.observationId)),
      ]),
    );
    const evicted: InterventionRow[] = [];
    for (const row of [...all.spare, ...all.active]) {
      if (total <= budget) break;
      if (row.pinned || kept.has(row.id)) continue;
      evicted.push(row);
      total -= sizes.get(row.id) ?? 0;
    }
    await this.dropSnapshots(manager, evicted);
    if (total <= budget || !keep.strict) {
      return lost + evicted.filter((row) => all.active.includes(row)).length;
    }
    const days = writeLimit('retentionDays');
    const oldest = stored.find((row) => !kept.has(row.id));
    throw new McpToolError(
      'UNDO_STORAGE_FULL',
      `ActoGraph keeps the previous state of the chronicles an AI changes, for ${days} days, and this account has no room left for it. Nothing was changed, because this change could not have been undone without losing the way back from a large removal. ${
        oldest
          ? `Room is freed from ${new Date(
              Number(oldest.createdAt) + days * DAY,
            ).toISOString()}.`
          : 'This chronicle is too large to be changed by an AI.'
      } Tell the user, who can still make the change in ActoGraph.`,
    );
  }

  /**
   * Même règle pour les projets : les 30 dernières photographies de chaque
   * projet, la première de chaque jour et celles d'avant une suppression.
   * Elles ne prennent jamais plus de la moitié de la place du compte, les plus
   * anciennes d'abord : une modification de projet n'est jamais refusée faute
   * de place, et ne chasse pas les photographies des chroniques.
   * Rend le nombre d'interventions en vigueur qui ne peuvent plus être annulées.
   */
  private async pruneProjects(
    manager: EntityManager,
    userId: UserId,
    keep: number[],
    expired: number,
  ): Promise<number> {
    const raw = await manager
      .createQueryBuilder(McpProjectIntervention, 'p')
      .select('p.id', 'id')
      .addSelect('p."projectId"', 'projectId')
      .addSelect('p.kind', 'kind')
      .addSelect('p."undoTarget"', 'undoTarget')
      .addSelect('p."contentHashBefore"', 'contentHashBefore')
      .addSelect('p."contentHashAfter"', 'contentHashAfter')
      .addSelect('p."createdAt"', 'createdAt')
      .addSelect('LENGTH(p.snapshot)', 'size')
      .where('p."userId" = :userId AND p."createdAt" >= :expired', {
        userId: toUserId(userId),
        expired,
      })
      .orderBy('p.id', 'ASC')
      .getRawMany();
    const rows = raw.map((row) => ({
      id: Number(row.id),
      projectId: Number(row.projectId),
      kind: row.kind as McpInterventionKind,
      undoTarget: row.undoTarget === null ? null : Number(row.undoTarget),
      contentHashBefore: row.contentHashBefore as string | null,
      contentHashAfter: row.contentHashAfter as string | null,
      size: Number(row.size),
      day: Math.floor(Number(row.createdAt) / DAY),
      hasSnapshot: Number(row.size) > 0 && row.contentHashBefore !== null,
    }));
    const projects = new Map<number, typeof rows>();
    for (const row of rows) {
      const own = projects.get(row.projectId) ?? [];
      own.push(row);
      projects.set(row.projectId, own);
    }
    const kept = new Set(keep);
    const drop: typeof rows = [];
    const pinned = new Set<number>();
    const perProject = writeLimit('snapshotsPerChronicle');
    for (const own of projects.values()) {
      const days = new Set<number>();
      for (const row of own) {
        if (!days.has(row.day) || row.kind === 'delete') pinned.add(row.id);
        days.add(row.day);
      }
      drop.push(
        ...own
          .filter((row) => row.hasSnapshot && !pinned.has(row.id))
          .filter((row) => !kept.has(row.id))
          .slice(0, -perProject),
      );
    }
    const dropped = new Set(drop);
    let total = rows
      .filter((row) => !dropped.has(row))
      .reduce((sum, row) => sum + row.size, 0);
    const cap = writeLimit('snapshotBytesPerUser') / 2;
    const rest = rows.filter((row) => row.hasSnapshot && !dropped.has(row));
    for (const row of [
      ...rest.filter((row) => !pinned.has(row.id)),
      ...rest.filter((row) => pinned.has(row.id)),
    ]) {
      if (total <= cap) break;
      if (kept.has(row.id)) continue;
      drop.push(row);
      total -= row.size;
    }
    if (!drop.length) return 0;
    await manager.update(
      McpProjectIntervention,
      { userId: toUserId(userId), id: In(drop.map(({ id }) => id)) },
      { snapshot: '' },
    );
    const gone = new Set(drop.map(({ id }) => id));
    let lost = 0;
    for (const own of projects.values())
      for (const row of activePath(own))
        if (gone.has(row.id) && row.kind !== 'undo') lost++;
    return lost;
  }

  /**
   * Photographies présentes, de la plus ancienne à la plus récente : celles qui
   * servent à annuler ce qui est en vigueur, et celles qui servent à refaire.
   */
  private byUse(rows: readonly InterventionRow[]) {
    const chronicles = new Map<number, InterventionRow[]>();
    for (const row of rows) {
      const own = chronicles.get(row.observationId);
      if (own) own.push(row);
      else chronicles.set(row.observationId, [row]);
    }
    const inEffect = new Set(
      [...chronicles.values()].flatMap((own) =>
        activePath(own).filter(({ kind }) => kind !== 'undo'),
      ),
    );
    const present = rows.filter(({ hasSnapshot }) => hasSnapshot);
    return {
      active: present.filter((row) => inEffect.has(row)),
      spare: present.filter((row) => !inEffect.has(row)),
    };
  }

  private async dropSnapshots(
    manager: EntityManager,
    rows: readonly InterventionRow[],
  ): Promise<void> {
    if (!rows.length) return;
    await manager.update(
      McpIntervention,
      { id: In(rows.map(({ id }) => id)) },
      { snapshot: null },
    );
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
    return rows.map(({ requestId, summary, ...row }) => {
      const undo = UNDO_REQUEST.exec(requestId ?? '');
      return {
        ...row,
        ...unpackSummary(summary),
        pinned: Boolean(row.pinned),
        createdAt: Number(row.createdAt),
        undoneAt: row.undoneAt === null ? null : Number(row.undoneAt),
        undoTarget: undo && Number(undo[1]),
        keptDisplay: undo?.[2] !== undefined,
        touchedDisplay: DISPLAY_REQUEST.test(requestId ?? ''),
        // Sans « avant », la colonne ne porte que la réponse d'un envoi.
        hasSnapshot: Boolean(row.hasSnapshot) && row.contentHashBefore !== null,
      };
    });
  }
}

/** Seul le saut de ligne sépare les deux : la phrase n'en garde aucun. */
const packSummary = (summary: string, basis?: McpProtocolBasis): string =>
  summary.replace(/\s+/g, ' ').slice(0, SUMMARY_LENGTH) +
  (basis ? `\n${JSON.stringify(basis)}` : '');

function unpackSummary(
  stored: string,
): Pick<InterventionRow, 'summary' | 'protocolBasis'> {
  const [summary, basis] = stored.split('\n');
  return { summary, ...(basis && { protocolBasis: JSON.parse(basis) }) };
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
