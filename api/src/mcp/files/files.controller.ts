import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { PublicWebRoute } from '@users/guards/web-route.guard';
import type { Response } from 'express';
import { MCP_FILE_ROUTE } from '../contracts/files-api';
import { tooManyRequests } from '../web/oauth-limit.guard';
import { QuietErrorsFilter } from '../web/quiet-errors.filter';
import { sha256 } from '../web/seal';
import { FileLimitGuard } from './file-limit.guard';
import { attachment } from './file-name';
import { WebFileLinks } from './web-file-links.service';

/**
 * À la fois, par lien. Chaque téléchargement garde le fichier en mémoire
 * jusqu'au dernier octet : un lecteur très lent ne doit pas les accumuler.
 */
const MAX_AT_ONCE = 3;

/**
 * Téléchargement direct. `@PublicWebRoute()` est voulu : le secret du lien est
 * la seule preuve demandée, aucune session ni aucun cookie n'est lu. Ce secret
 * ne doit apparaître dans aucun journal ni aucune réponse.
 */
@Controller(MCP_FILE_ROUTE)
@UseFilters(QuietErrorsFilter)
@UseGuards(FileLimitGuard)
export class McpFilesController {
  private readonly active = new Map<string, number>();

  constructor(private readonly links: WebFileLinks) {}

  /** `HEAD` compris. Le nom n'est là que pour la lecture : il n'est pas comparé. */
  @Get(':token/:name')
  @PublicWebRoute()
  async download(
    @Param('token') token: string,
    @Res() res: Response,
  ): Promise<void> {
    // Refus compris : rien ne distingue un lien coupé d'un lien inventé.
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    this.enter(sha256(token), res);
    const file = await this.links.open(token);
    if (!file) throw new NotFoundException();
    // `setHeader` et non `set`, qui compléterait le type.
    for (const [name, value] of Object.entries({
      'Content-Type': file.mime,
      'Content-Length': file.content.byteLength,
      'Content-Disposition': attachment(file.name),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      // Un SVG peut porter du script : jamais exécuté sous cette origine.
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'Cross-Origin-Resource-Policy': 'same-origin',
    })) {
      res.setHeader(name, value);
    }
    res.end(file.content);
  }

  private enter(link: string, res: Response): void {
    const count = this.active.get(link) ?? 0;
    if (count >= MAX_AT_ONCE) throw tooManyRequests(res);
    this.active.set(link, count + 1);
    res.once('close', () => {
      const left = (this.active.get(link) ?? 1) - 1;
      if (left) this.active.set(link, left);
      else this.active.delete(link);
    });
  }
}
