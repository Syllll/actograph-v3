import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { UserRolesGuard } from '@users/guards/user-roles.guard';
import { Roles } from '@users/utils/roles.decorator';
import { allMainUsers } from '@users/utils/user-role.enum';
import { Type } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsInt,
  IsString,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { isWebMode } from 'config/mode';
import { toUserId, UserId } from '../contracts/context';
import type {
  McpActivityResponse,
  McpDesktopKeyResponse,
  McpEnableRequest,
  McpInterventionView,
  McpSettingsView,
  McpUndoRequest,
  McpUndoResponse,
} from '../contracts/settings-api';
import { McpActivityService } from './activity.service';
import {
  loginTooOld,
  McpSettingsService,
  signedInRecently,
  WebVisit,
} from './settings.service';

export class EnableMcpDto implements McpEnableRequest {
  @Equals(true)
  acceptedWarning!: true;
}

const MAX_ID = 2 ** 31 - 1;

/**
 * Numéro signé du journal : positif pour une chronique, négatif pour un projet.
 * Lu sur le texte reçu : une conversion préalable accepterait `-1e3` ou `+1`.
 */
export function journalEntry(value: string): number {
  if (!/^-?[1-9][0-9]{0,9}$/.test(value) || Math.abs(Number(value)) > MAX_ID) {
    throw new BadRequestException('Invalid integer parameter');
  }
  return Number(value);
}

export class McpActivityQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_ID)
  since?: number;
}

export class McpInterventionsQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ID)
  chronicleId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class UndoInterventionDto implements McpUndoRequest {
  @IsOptional()
  @IsString()
  projectConfirmation?: string;

  @IsOptional()
  @IsBoolean()
  includeLater?: boolean;
}

/** Compte de la session, posé par `JwtAuthGuard`. */
interface SessionRequest {
  user: WebVisit & { id: number };
}

/**
 * Web sans adresse publique : la fonction n'existe pas. Le dire par une réponse
 * vide, et non par un 404 : l'interface, qui pose la question à chaque
 * ouverture, masque la section et le navigateur n'affiche aucune erreur.
 */
@Controller('mcp-admin')
@UseGuards(JwtAuthGuard, UserRolesGuard)
@Roles(...allMainUsers)
export class McpAbsentController {
  @Get('settings')
  @HttpCode(204)
  view(): void {
    // Rien à dire de plus.
  }
}

/** Réglages MCP de l'interface. L'IA n'y a jamais accès. */
@Controller('mcp-admin')
@UseGuards(JwtAuthGuard, UserRolesGuard)
@Roles(...allMainUsers)
export class McpAdminController {
  constructor(
    private readonly settings: McpSettingsService,
    private readonly journal: McpActivityService,
  ) {}

  @Get('settings')
  async view(@Req() req: SessionRequest): Promise<McpSettingsView> {
    return this.settings.view(await this.owner(req));
  }

  @Post('enable')
  @HttpCode(200)
  async enable(
    @Req() req: SessionRequest,
    @Body() body: EnableMcpDto,
  ): Promise<McpSettingsView> {
    const userId = await this.owner(req);
    if (isWebMode() && !signedInRecently(req.user)) throw loginTooOld();
    await this.settings.enable(userId, body);
    return this.settings.view(userId);
  }

  @Post('disable')
  @HttpCode(200)
  async disable(@Req() req: SessionRequest): Promise<McpSettingsView> {
    const userId = await this.owner(req);
    await this.settings.disable(userId);
    return this.settings.view(userId);
  }

  @Post('desktop-key')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async desktopKey(@Req() req: SessionRequest): Promise<McpDesktopKeyResponse> {
    if (isWebMode()) throw new NotFoundException();
    return this.settings.createDesktopKey(await this.owner(req));
  }

  @Post('visit')
  @HttpCode(200)
  async visit(@Req() req: SessionRequest): Promise<McpSettingsView> {
    if (!isWebMode()) throw new NotFoundException();
    const userId = await this.owner(req);
    await this.settings.recordWebVisit(userId, req.user);
    return this.settings.view(userId);
  }

  /** Interrogée toutes les 5 secondes par l'interface, fonction activée. */
  @Get('activity')
  async activity(
    @Req() req: SessionRequest,
    @Query() { since }: McpActivityQuery,
  ): Promise<McpActivityResponse> {
    return this.journal.activity(await this.owner(req), since);
  }

  @Get('interventions')
  async interventions(
    @Req() req: SessionRequest,
    @Query() { chronicleId, limit }: McpInterventionsQuery,
  ): Promise<McpInterventionView[]> {
    return this.journal.interventions(await this.owner(req), {
      chronicleId,
      limit,
    });
  }

  /**
   * `entry` et non `id` : sur le web, tout paramètre `id` doit être un
   * identifiant de base, donc positif. Celui-ci est le numéro signé du journal,
   * négatif pour un changement de projet.
   */
  @Post('interventions/:entry/undo')
  @HttpCode(200)
  async undo(
    @Req() req: SessionRequest,
    // `string` : le texte d'origine arrive ici sans conversion.
    @Param('entry') entry: string,
    @Body() body: UndoInterventionDto,
  ): Promise<McpUndoResponse> {
    const id = journalEntry(entry);
    return this.journal.undo(await this.owner(req), id, body);
  }

  /** La porte du bureau sert le compte local, et lui seul la règle. */
  private async owner({ user }: SessionRequest): Promise<UserId> {
    const userId = toUserId(user.id);
    if (!isWebMode() && userId !== (await this.settings.findLocalUserId())) {
      throw new ForbiddenException();
    }
    return userId;
  }
}
