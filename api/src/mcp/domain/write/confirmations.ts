/**
 * Confirmation des trois actions critiques : supprimer des chroniques, en vider
 * une, annuler par-dessus un travail fait à la main.
 *
 * Dans la transaction d'une écriture, avant le premier changement :
 *
 *   await confirmations.require(manager, ctx, {
 *     tool: 'delete_chronicles',
 *     targets: [{ chronicleId, contentHash }],
 *     sayToUser: `Move ${quoteName(name)} to the trash?`,
 *     ticket: input.confirmationTicket,
 *   });
 *
 * - déjà confirmée : le ticket est marqué utilisé dans cette transaction, et
 *   l'appel continue ;
 * - pas encore : la transaction est annulée, puis `guard` crée un ticket et
 *   lance `ConfirmationRequired`, que le serveur change en carte (si le client
 *   sait en afficher) ou en réponse écrite. L'outil n'a rien à en faire.
 *
 * `guard` entoure `McpDb.write` ; `ChronicleWriter` et `Undoer` s'en chargent.
 *
 * Le ticket est un numéro aléatoire dont seule l'empreinte est stockée, pour la
 * carte comme pour la réponse écrite : rien à signer, et l'usage unique vaut
 * dans les deux cas. Limite connue : il protège d'une erreur, pas d'une IA qui
 * confirmerait seule. Rien de ce qui se confirme n'est irréversible.
 */
import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { EntityManager } from 'typeorm';
import { toUserId, UserId } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import type { SnapshotLike } from '../../contracts/snapshot';
import { ConfirmationRequired, McpCallContext } from '../../contracts/tool';
import { McpConfirmation } from '../../db/entities/mcp-confirmation.entity';
import { McpDb } from '../../db/mcp-db';
import { contentOf, Survival, survivalOf, wouldEmpty } from './emptying';
import { Interventions } from './interventions';
import { MINUTE, writeLimit } from './limits';
import { chronicleHash, LoadedChronicle } from './snapshot-codec';

export interface ConfirmationTarget {
  chronicleId: number;
  /** Empreinte actuelle : un ticket ne vaut plus si la chronique a changé. Null à la corbeille. */
  contentHash: string | null;
}

export interface ConfirmationRequest {
  tool: string;
  targets: ConfirmationTarget[];
  /** Ce qui sera fait d'autre que désigner les cibles, par exemple les arguments. */
  operation?: unknown;
  /** Phrase complète, en anglais ; noms de chroniques par `quoteName`. */
  sayToUser: string;
  /** Ticket renvoyé par l'IA. Ignoré si le client affiche des cartes. */
  ticket?: string;
}

type AfterState = Pick<SnapshotLike, 'protocol' | 'readings'>;

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

/** Sort de la transaction pour l'annuler ; ne quitte jamais `guard`. */
class Unconfirmed extends Error {
  constructor(
    readonly sayToUser: string,
    readonly row: { tool: string; targetsHash: string },
  ) {
    super('Confirmation required');
  }
}

@Injectable()
export class Confirmations {
  constructor(
    private readonly db: McpDb,
    private readonly interventions: Interventions,
  ) {}

  async require(
    manager: EntityManager,
    ctx: McpCallContext,
    request: ConfirmationRequest,
  ): Promise<void> {
    const { tool, sayToUser } = request;
    const targetsHash = targetsHashOf(ctx, request);
    const ticket = ctx.canElicit ? ctx.confirmation?.ticket : request.ticket;
    if (ticket === undefined) {
      throw new Unconfirmed(sayToUser, { tool, targetsHash });
    }
    const now = Date.now();
    const { affected } = await manager
      .createQueryBuilder()
      .update(McpConfirmation)
      .set({ usedAt: now })
      .where('"hash" = :hash', { hash: sha256(ticket) })
      .andWhere('"userId" = :userId', { userId: toUserId(ctx.userId) })
      .andWhere('"epoch" = :epoch', { epoch: ctx.epoch })
      .andWhere('"clientId" = :clientId', { clientId: ctx.clientId })
      .andWhere('"tool" = :tool', { tool })
      .andWhere('"targetsHash" = :targetsHash', { targetsHash })
      .andWhere('"usedAt" IS NULL')
      .andWhere('"expiresAt" > :now', { now })
      .execute();
    if (affected === 1) return;
    // Même réponse dans tous les cas : ne rien dire d'un ticket d'autrui.
    throw new McpToolError(
      'CONFIRMATION_INVALID',
      'This confirmation is not valid: it has expired, was already used, was given for something else, or the chronicle has changed since. Nothing was changed. Call the tool again without "confirmationTicket", show the new "sayToUser" to the user, and wait for an explicit yes.',
    );
  }

  /**
   * À appeler dès qu'une écriture peut retirer ou remplacer des relevés ou des
   * catégories, avant d'écrire. `after` : l'état calculé. Sans effet si
   * l'écriture ne vide pas la chronique (règle dans `emptying.ts`).
   */
  async requireIfEmptying(
    manager: EntityManager,
    ctx: McpCallContext,
    request: {
      tool: string;
      before: LoadedChronicle;
      after: AfterState;
      /** Arguments de l'appel, sans le ticket. */
      operation: unknown;
      ticket?: string;
    },
  ): Promise<void> {
    const { tool, before, operation, ticket } = request;
    const emptied = await this.emptied(
      manager,
      ctx.userId,
      before,
      request.after,
    );
    if (!emptied) return;
    await this.require(manager, ctx, {
      tool,
      operation,
      ticket,
      targets: [{ chronicleId: before.id, contentHash: chronicleHash(before) }],
      sayToUser: `Remove or overwrite most of the content of ${quoteName(
        before.name,
      )}? ${describeSurvival(
        emptied.survival,
      )} You can undo this for ${writeLimit('retentionDays')} days.`,
    });
    // Accordé : ce qui permet d'y revenir est gardé 30 jours, quelles que
    // soient les écritures suivantes.
    await this.interventions.pinForUndo(
      manager,
      ctx.userId,
      before.id,
      emptied.interventionId,
    );
  }

  /** Vrai si cette écriture demanderait un accord : pour le dire dans un essai. */
  async wouldEmpty(
    manager: EntityManager,
    ctx: McpCallContext,
    before: LoadedChronicle,
    after: AfterState,
  ): Promise<boolean> {
    return !!(await this.emptied(manager, ctx.userId, before, after));
  }

  /**
   * Ce qui resterait de la chronique si elle passait de `before` à `target`,
   * quand ce passage la vide ; rien sinon. Sert aussi à l'annulation, qui
   * retire des relevés sans passer par les outils d'écriture.
   */
  async emptied(
    manager: EntityManager,
    userId: UserId,
    before: LoadedChronicle,
    target: AfterState,
  ): Promise<{ survival: Survival; interventionId?: number } | undefined> {
    const current = contentOf(before);
    const after = contentOf(target);
    const baselines = await this.interventions.emptyingBaselines(
      manager,
      userId,
      before,
    );
    for (const { content, interventionId } of baselines) {
      const survival = survivalOf(content, after);
      if (wouldEmpty(survivalOf(content, current), survival)) {
        return { survival, interventionId };
      }
    }
    return undefined;
  }

  /** Exécute une écriture et, si elle attend un accord, prépare la demande. */
  async guard<T>(ctx: McpCallContext, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (!(error instanceof Unconfirmed)) throw error;
      const { row, sayToUser } = error;
      // Transaction à part : celle de l'écriture vient d'être annulée.
      const ticket = await this.db.write([], async (manager) => {
        await this.db.assertEnabled(manager, ctx);
        return this.issue(manager, ctx, row);
      });
      throw new ConfirmationRequired(ticket, sayToUser);
    }
  }

  private async issue(
    manager: EntityManager,
    ctx: McpCallContext,
    row: { tool: string; targetsHash: string },
  ): Promise<string> {
    const userId = toUserId(ctx.userId);
    const now = Date.now();
    await manager
      .createQueryBuilder()
      .delete()
      .from(McpConfirmation)
      .where('"userId" = :userId', { userId })
      .andWhere('"expiresAt" <= :now', { now })
      .execute();
    const ticket = randomBytes(32).toString('base64url');
    await manager.insert(McpConfirmation, {
      hash: sha256(ticket),
      userId,
      epoch: ctx.epoch,
      clientId: ctx.clientId,
      ...row,
      expiresAt: now + writeLimit('confirmationMinutes') * MINUTE,
    });
    return ticket;
  }
}

function targetsHashOf(
  ctx: McpCallContext,
  { targets, operation }: ConfirmationRequest,
): string {
  return sha256(
    JSON.stringify([
      // Un ticket montré à l'IA ne peut pas passer pour une carte acceptée.
      ctx.canElicit ? 'card' : 'ticket',
      [...targets]
        .sort((a, b) => a.chronicleId - b.chronicleId)
        .map(({ chronicleId, contentHash }) => [chronicleId, contentHash]),
      operation ?? null,
    ]),
  );
}

/**
 * Nom à placer dans une phrase montrée à l'utilisateur. Il vient peut-être d'un
 * fichier reçu : ni caractère invisible, ni guillemet qui fermerait la citation.
 */
export function quoteName(name: string): string {
  const clean = name
    .replace(/\s+/g, ' ')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/["“”«»„‟]/g, "'")
    .trim();
  const letters = [...clean];
  return `"${
    letters.length > 60 ? letters.slice(0, 59).join('') + '…' : clean
  }"`;
}

export function describeSurvival(
  survival: Survival,
  lead = 'Before the recent AI changes, it had',
): string {
  const { readings, categories, observables } = survival;
  const list = (key: 'before' | 'kept') =>
    [
      count(readings[key], 'reading'),
      ...(observables.before
        ? [count(observables[key], 'observable') + ' in use']
        : []),
      count(categories[key], 'category', 'categories'),
    ].join(', ');
  return `${lead} ${list('before')}. Of these, would remain unchanged: ${list(
    'kept',
  )}.`;
}

export function count(
  value: number,
  singular: string,
  plural = singular + 's',
): string {
  return `${value} ${value === 1 ? singular : plural}`;
}
