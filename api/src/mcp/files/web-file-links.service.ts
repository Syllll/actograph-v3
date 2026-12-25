import { Injectable } from '@nestjs/common';
import { McpFile } from '../db/entities/mcp-file.entity';
import { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { McpDb } from '../db/mcp-db';
import { WebAccess } from '../web/access.service';
import { sha256 } from '../web/seal';

/** 32 octets tirés au hasard, en base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export interface StoredFile {
  name: string;
  mime: string;
  content: Buffer;
}

/**
 * Ouvre un fichier à partir du seul secret de son lien. Le lien ne vaut que
 * tant que la connexion qui l'a produit vaut : même décision que pour `/mcp`,
 * relue ici. Une nouvelle façon de couper l'accès coupe donc aussi les liens.
 */
@Injectable()
export class WebFileLinks {
  constructor(private readonly db: McpDb, private readonly access: WebAccess) {}

  /** `null` pour un lien faux, expiré, effacé ou coupé, sans distinction. */
  async open(token: string): Promise<StoredFile | null> {
    if (!TOKEN.test(token)) return null;
    return this.db.read(async (manager) => {
      const file = await manager
        .createQueryBuilder(McpFile, 'file')
        .where('file.id = :id', { id: sha256(token) })
        .andWhere('file."expiresAt" > :now', { now: Date.now() })
        .getOne();
      if (!file) return null;
      // Conditions écrites : TypeORM retire d'un `where` objet une valeur nulle.
      const grant = await manager
        .createQueryBuilder(OAuthGrant, 'g')
        .where('g.id = :id', { id: file.grantId })
        .andWhere('g.userId = :userId', { userId: file.userId })
        .getOne();
      if ((await this.access.decide(manager, grant)).refusal !== null) {
        return null;
      }
      return {
        name: file.name,
        mime: file.mime,
        content: Buffer.from(file.bytes, 'base64'),
      };
    });
  }
}
