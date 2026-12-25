import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { QuietErrorsFilter } from './quiet-errors.filter';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { UserRolesGuard } from '@users/guards/user-roles.guard';
import { Roles } from '@users/utils/roles.decorator';
import { allMainUsers } from '@users/utils/user-role.enum';
import { IsString, MaxLength } from 'class-validator';
import { toUserId } from '../contracts/context';
import type {
  McpWebConnectionView,
  McpWebDecisionResponse,
  McpWebRequestBody,
  McpWebRequestView,
} from '../contracts/web-api';
import type { WebVisit } from '../settings/settings.service';
import { WebAuthorization } from './authorization.service';
import { WebGrants } from './grants.service';

export class McpWebRequestDto implements McpWebRequestBody {
  @IsString()
  @MaxLength(24_000)
  request!: string;
}

/** Compte de la session, posé par `JwtAuthGuard`. */
interface SessionRequest {
  user: WebVisit & { id: number };
}

/** Écran d'accord et connexions, pour l'interface. L'IA n'y a jamais accès. */
@Controller('mcp-admin')
@UseFilters(QuietErrorsFilter)
@UseGuards(JwtAuthGuard, UserRolesGuard)
@Roles(...allMainUsers)
export class McpWebAdminController {
  constructor(
    private readonly authorization: WebAuthorization,
    private readonly grants: WebGrants,
  ) {}

  @Post('oauth/requests/describe')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  describe(
    @Req() { user }: SessionRequest,
    @Body() { request }: McpWebRequestDto,
  ): Promise<McpWebRequestView> {
    return this.authorization.describe(toUserId(user.id), user, request);
  }

  @Post('oauth/requests/approve')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  approve(
    @Req() { user }: SessionRequest,
    @Body() { request }: McpWebRequestDto,
  ): Promise<McpWebDecisionResponse> {
    return this.authorization.approve(toUserId(user.id), user, request);
  }

  @Post('oauth/requests/deny')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  deny(
    @Req() { user }: SessionRequest,
    @Body() { request }: McpWebRequestDto,
  ): Promise<McpWebDecisionResponse> {
    return this.authorization.deny(toUserId(user.id), request);
  }

  @Get('connections')
  connections(
    @Req() { user }: SessionRequest,
  ): Promise<McpWebConnectionView[]> {
    return this.grants.list(toUserId(user.id), user);
  }

  @Delete('connections/:id')
  @HttpCode(204)
  async disconnect(
    @Req() { user }: SessionRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    if (!(await this.grants.disconnect(toUserId(user.id), id))) {
      throw new NotFoundException();
    }
  }
}
