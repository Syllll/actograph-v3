import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { randomBytes } from 'node:crypto';
import { McpContext, toUserId } from '../contracts/context';
import { McpToolError } from '../contracts/errors';
import { McpFile } from '../db/entities/mcp-file.entity';
import { GrantContext, McpDb } from '../db/mcp-db';
import { sha256 } from '../web/seal';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Par compte. Un fichier vit une heure : la place se libère d'elle-même. */
export const FILE_LIMITS = {
  lifetimeMs: HOUR,
  maxFiles: 20,
  maxBytes: 50 * 1024 * 1024,
};

/** Fichiers de la porte web, gardés en base le temps d'un téléchargement. */
@Injectable()
export class WebFiles implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('McpFiles');
  private timer?: NodeJS.Timeout;

  constructor(private readonly db: McpDb) {}

  onModuleInit(): void {
    // Aucun fichier n'est gardé en base sur le bureau.
    if (!isWebMode()) return;
    this.timer = setInterval(() => void this.purge(), HOUR);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Rend le secret du lien, qui n'existe en clair qu'ici. */
  async store(
    ctx: McpContext,
    {
      name,
      mime,
      content,
    }: { name: string; mime: string; content: Uint8Array },
  ): Promise<{ token: string; expiresAt: number }> {
    const userId = toUserId(ctx.userId);
    const { grantId } = ctx as Partial<GrantContext>;
    // Sans connexion, rien ne couperait le lien.
    if (!grantId) throw new Error('A file link needs a web connection');
    const size = content.byteLength;
    const bytes = Buffer.from(
      content.buffer,
      content.byteOffset,
      size,
    ).toString('base64');
    return this.db.write([], async (manager) => {
      // Prend le verrou du compte : deux envois ne dépassent pas les plafonds.
      await this.db.assertEnabled(manager, ctx);
      const now = Date.now();
      await manager
        .createQueryBuilder()
        .delete()
        .from(McpFile)
        .where('"expiresAt" <= :now', { now })
        .execute();
      const used = await manager
        .createQueryBuilder(McpFile, 'file')
        .select('COUNT(*)', 'files')
        .addSelect('COALESCE(SUM(file.size), 0)', 'total')
        .addSelect('MIN(file."expiresAt")', 'next')
        .where('file."userId" = :userId', { userId })
        .getRawOne<
          Record<'files' | 'total' | 'next', number | string | null>
        >();
      const { maxFiles, maxBytes, lifetimeMs } = FILE_LIMITS;
      if (
        Number(used?.files) >= maxFiles ||
        Number(used?.total) + size > maxBytes
      ) {
        throw tooManyFiles(size > maxBytes ? null : Number(used?.next) - now);
      }
      const token = randomBytes(32).toString('base64url');
      const expiresAt = now + lifetimeMs;
      await manager.insert(McpFile, {
        id: sha256(token),
        userId,
        grantId,
        name,
        mime,
        bytes,
        size,
        expiresAt,
      });
      return { token, expiresAt };
    });
  }

  /** Efface les fichiers périmés de tous les comptes. */
  async purge(): Promise<void> {
    try {
      await this.db.write([], (manager) =>
        manager
          .createQueryBuilder()
          .delete()
          .from(McpFile)
          .where('"expiresAt" <= :now', { now: Date.now() })
          .execute(),
      );
    } catch {
      this.logger.error('Purge of expired files failed');
    }
  }
}

const tooManyFiles = (waitMs: number | null) =>
  new McpToolError(
    'FILE_LIMIT_REACHED',
    waitMs === null
      ? 'This document is too large to be prepared for download. Tell the user to export it from ActoGraph itself.'
      : `The user already has as many files waiting for download as ActoGraph keeps. The links already given still work. The next place is free in ${Math.max(
          1,
          Math.ceil(waitMs / MINUTE),
        )} minutes; until then, tell the user to export from ActoGraph itself.`,
  );
