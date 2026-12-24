import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { UserRolesGuard } from '@users/guards/user-roles.guard';
import { Roles } from '@users/utils/roles.decorator';
import { allMainUsers } from '@users/utils/user-role.enum';
import { Equals } from 'class-validator';
import { isWebMode } from 'config/mode';
import { toUserId, UserId } from '../contracts/context';
import type { McpEnableRequest } from '../contracts/settings-api';
import {
  DesktopKeyResponse,
  McpSettingsService,
  SettingsView,
} from './settings.service';

export class EnableMcpDto implements McpEnableRequest {
  @Equals(true)
  acceptedWarning!: true;
}

/** Compte de la session, posé par `JwtAuthGuard`. */
interface SessionRequest {
  user: { id: number; professionalUntil?: number | null };
}

/** Réglages MCP de l'interface. L'IA n'y a jamais accès. */
@Controller('mcp-admin')
@UseGuards(JwtAuthGuard, UserRolesGuard)
@Roles(...allMainUsers)
export class McpAdminController {
  constructor(private readonly settings: McpSettingsService) {}

  @Get('settings')
  async view(@Req() req: SessionRequest): Promise<SettingsView> {
    return this.settings.view(await this.owner(req));
  }

  @Post('enable')
  @HttpCode(200)
  async enable(
    @Req() req: SessionRequest,
    @Body() body: EnableMcpDto,
  ): Promise<SettingsView> {
    const userId = await this.owner(req);
    await this.settings.enable(userId, body);
    return this.settings.view(userId);
  }

  @Post('disable')
  @HttpCode(200)
  async disable(@Req() req: SessionRequest): Promise<SettingsView> {
    const userId = await this.owner(req);
    await this.settings.disable(userId);
    return this.settings.view(userId);
  }

  @Post('desktop-key')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async desktopKey(@Req() req: SessionRequest): Promise<DesktopKeyResponse> {
    if (isWebMode()) throw new NotFoundException();
    return this.settings.createDesktopKey(await this.owner(req));
  }

  @Post('visit')
  @HttpCode(200)
  async visit(@Req() req: SessionRequest): Promise<SettingsView> {
    if (!isWebMode()) throw new NotFoundException();
    const userId = await this.owner(req);
    await this.settings.recordWebVisit(userId, req.user.professionalUntil);
    return this.settings.view(userId);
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
