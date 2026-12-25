import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { UserRolesGuard } from '@users/guards/user-roles.guard';
import { Roles } from '@users/utils/roles.decorator';
import { allMainUsers } from '@users/utils/user-role.enum';
import type { Response } from 'express';
import { toUserId } from '../contracts/context';
import { MCP_FILE_ROUTE } from '../contracts/files-api';
import { QuietErrorsFilter } from '../web/quiet-errors.filter';
import { attachment } from './file-name';
import { WebFiles } from './web-files.service';

/** Téléchargement par l'interface, avec la session de l'utilisateur. */
@Controller(MCP_FILE_ROUTE)
@UseFilters(QuietErrorsFilter)
@UseGuards(JwtAuthGuard, UserRolesGuard)
@Roles(...allMainUsers)
export class McpFilesController {
  constructor(private readonly files: WebFiles) {}

  @Get(':id')
  async download(
    @Req() { user }: { user: { id: number } },
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.files.find(toUserId(user.id), id);
    if (!file) throw new NotFoundException();
    res
      .set({
        'Content-Type': file.mime.startsWith('text/')
          ? `${file.mime}; charset=utf-8`
          : file.mime,
        // Jamais affiché dans la page : un SVG peut porter du script.
        'Content-Disposition': attachment(file.name),
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'no-store',
      })
      .end(file.content);
  }
}
