import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsString, Matches, MaxLength } from 'class-validator';
import { WEB_SESSION_PATH } from '../../../web-http';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { WebSessionService, WebUser } from '../services/web-session.service';
import { WebAccountService } from '../services/web-account.service';

class ExchangeDto {
  @IsString()
  @MaxLength(8192)
  @Matches(/^[a-zA-Z0-9._~+\/-]+=*$/)
  siteToken!: string;
}

class RefreshDto {
  @IsString()
  @MaxLength(8192)
  token!: string;
}

// En web, ces routes remplacent entièrement les contrôleurs de comptes,
// d'administration, d'authentification locale et de licences du bureau.
@Controller()
export class WebSessionController {
  constructor(
    private readonly sessions: WebSessionService,
    private readonly accounts: WebAccountService,
  ) {}

  @Get('security/say-hi')
  health(): string {
    return 'hi';
  }

  @Post(WEB_SESSION_PATH)
  @HttpCode(200)
  exchange(@Body() body: ExchangeDto) {
    return this.sessions.exchange(body.siteToken);
  }

  @Post('auth-jwt/refreshToken')
  @HttpCode(200)
  refresh(@Body() body: RefreshDto) {
    return this.sessions.refresh(body.token);
  }

  @Delete(WEB_SESSION_PATH)
  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  logout(@Req() req: { user: WebUser }) {
    return this.sessions.revoke(req.user.sid);
  }

  @Get('users/current')
  @UseGuards(JwtAuthGuard)
  current(@Req() req: { user: WebUser }) {
    return this.accounts.current(req.user.id);
  }

  @Delete('users/current')
  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  deleteCurrent(@Req() req: { user: WebUser }) {
    return this.accounts.deleteCurrent(req.user.id);
  }
}
