import { lockObservationOwner } from '@core/observations/services/observation-quota';
import {
  withObservationWriteLocks,
  withObservationWriteTransaction,
} from '@core/observations/services/observation-write-lock';
import { Injectable, NotFoundException } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { McpContext, toUserId } from '../contracts/context';
import { McpToolError } from '../contracts/errors';
import { activationOf } from './activation';
import { McpSettings } from './entities/mcp-settings.entity';
import { OAuthGrant } from './entities/oauth-grant.entity';

/** Contexte posé par la porte web : l'appel tient à une connexion précise. */
export interface GrantContext extends McpContext {
  grantId: number;
}

/**
 * Seul passage du code MCP vers la base.
 *
 * SQLite n'a qu'une connexion : une écriture hors de la file est annulée avec
 * la transaction d'un autre si celle-ci échoue, et une lecture hors de la file
 * voit ses lignes non validées. `lastUsedAt` et les révocations passent donc
 * aussi par `write`.
 *
 * Dans `write`, ne jamais appeler une méthode de service qui prend elle-même la
 * file (`ReadingService.applyBatch`, `ObservationService.update`…) : elle
 * attendrait la fin de la transaction qui l'attend. Celles qui acceptent un
 * `manager` conviennent.
 */
@Injectable()
export class McpDb {
  private readonly scope = new AsyncLocalStorage<'read' | 'write'>();

  constructor(private readonly dataSource: DataSource) {}

  /** Lectures cohérentes entre elles : aucune écriture ne s'intercale. */
  async read<T>(fn: (manager: EntityManager) => Promise<T>): Promise<T> {
    this.assertNotNested();
    if (this.dataSource.options.type === 'postgres') {
      return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
        await manager.query('SET TRANSACTION READ ONLY');
        return this.scope.run('read', () => fn(manager));
      });
    }
    return withObservationWriteLocks(this.dataSource, [], () =>
      this.scope.run('read', () => fn(this.dataSource.manager)),
    );
  }

  /**
   * Une transaction, annulée en entier si `fn` échoue. `observationIds` : les
   * chroniques touchées, quand elles sont connues d'avance. Leur verrou en base
   * se prend par `OwnedChronicles.load(…, { lock: true })`.
   */
  async write<T>(
    observationIds: number[],
    fn: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    this.assertNotNested();
    return withObservationWriteTransaction(
      this.dataSource,
      observationIds,
      (manager) => this.scope.run('write', () => fn(manager)),
    );
  }

  /**
   * Refuse si la fonction est désactivée, si la preuve d'accès date d'une
   * activation passée ou si la connexion web a été supprimée. À appeler en premier dans chaque écriture d'outil : une
   * désactivation arrête ainsi un appel déjà lancé.
   *
   * En écriture sur PostgreSQL, la ligne reste verrouillée jusqu'au COMMIT :
   * la désactivation attend l'écriture en cours, ou la bloque. Le compte est
   * verrouillé d'abord, dans l'ordre suivi par l'effacement de compte.
   */
  async assertEnabled(manager: EntityManager, ctx: McpContext): Promise<void> {
    const userId = toUserId(ctx.userId);
    const locking = this.scope.getStore() === 'write';
    if (locking) await this.lockOwner(manager, userId);
    const query = manager
      .createQueryBuilder(McpSettings, 'settings')
      .where('settings.userId = :userId', { userId });
    if (locking && manager.connection.options.type === 'postgres') {
      query.setLock('pessimistic_read');
    }
    // Sans ligne à verrouiller, le verrou du compte ci-dessus suffit.
    const { enabled, epoch } = activationOf(await query.getOne());
    if (!enabled || epoch !== ctx.epoch) {
      throw disabled();
    }
    const { grantId } = ctx as Partial<GrantContext>;
    if (grantId === undefined) return;
    // La révocation prend le verrou du compte : elle est déjà visible, ou
    // attend la fin de cette écriture.
    const grant = await manager.findOneBy(OAuthGrant, {
      id: grantId,
      userId,
      revokedAt: IsNull(),
    });
    if (!grant) throw disabled();
  }

  private async lockOwner(manager: EntityManager, userId: number) {
    try {
      await lockObservationOwner(manager, userId);
    } catch (error) {
      // Compte effacé entre l'authentification et l'écriture.
      if (error instanceof NotFoundException) throw disabled();
      throw error;
    }
  }

  private assertNotNested(): void {
    // Sans ce contrôle, l'appel imbriqué bloquerait toutes les écritures de
    // l'application, sans aucun message.
    if (this.scope.getStore()) {
      throw new Error('McpDb calls cannot be nested: reuse the manager');
    }
  }
}

const disabled = () =>
  new McpToolError(
    'MCP_DISABLED',
    'The user has turned off AI access in ActoGraph, or this connection is no longer valid. Nothing was changed. Ask the user to turn it on again in ActoGraph preferences and reconnect.',
  );
