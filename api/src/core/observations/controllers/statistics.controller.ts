import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  ParseIntPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { BaseController } from '@utils/controllers/base.controller';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { UserRolesGuard } from '@users/guards/user-roles.guard';
import { Roles } from '@users/utils/roles.decorator';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import { StatisticsService } from '../services/statistics.service';
import { ObservationService } from '../services/observation/index.service';
import { GeneralStatisticsDto } from '../dtos/statistics-general.dto';
import { CategoryStatisticsDto } from '../dtos/statistics-category.dto';
import {
  ConditionalStatisticsRequestDto,
  ConditionalStatisticsDto,
} from '../dtos/statistics-conditional.dto';

/**
 * `?includePauses=true|false` : compter ou non le temps de pause. Absent ou
 * autre valeur : le réglage de la chronique (`meta.pausesInStatistics`).
 * `?includeSessionGaps=true|false` : de même pour le temps entre les séances
 * (`meta.sessionGapsInStatistics`).
 */
function parseOptionalBoolean(value: unknown): boolean | undefined {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

@Controller('observations/:id/statistics')
export class StatisticsController extends BaseController {
  constructor(
    private readonly statisticsService: StatisticsService,
    private readonly observationService: ObservationService,
  ) {
    super();
  }

  @Get('general')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async getGeneralStatistics(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Query('includePauses') includePauses?: string,
    @Query('includeSessionGaps') includeSessionGaps?: string,
  ): Promise<GeneralStatisticsDto> {
    const user = req.user;

    // Check if user can access the observation
    await this.observationService.check.canUserAccessObservation({
      observationId: id,
      userId: user.id,
    });

    return await this.statisticsService.getGeneralStatistics(
      id,
      parseOptionalBoolean(includePauses),
      parseOptionalBoolean(includeSessionGaps),
    );
  }

  @Get('category/:categoryId')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async getCategoryStatistics(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Param('categoryId') categoryId: string,
    @Query('includePauses') includePauses?: string,
    @Query('includeSessionGaps') includeSessionGaps?: string,
  ): Promise<CategoryStatisticsDto> {
    const user = req.user;

    // Check if user can access the observation
    await this.observationService.check.canUserAccessObservation({
      observationId: id,
      userId: user.id,
    });

    return await this.statisticsService.getCategoryStatistics(
      id,
      categoryId,
      parseOptionalBoolean(includePauses),
      parseOptionalBoolean(includeSessionGaps),
    );
  }

  @Post('conditional')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async getConditionalStatistics(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Body() request: ConditionalStatisticsRequestDto,
    @Query('includePauses') includePauses?: string,
    @Query('includeSessionGaps') includeSessionGaps?: string,
  ): Promise<ConditionalStatisticsDto> {
    const user = req.user;

    // Check if user can access the observation
    await this.observationService.check.canUserAccessObservation({
      observationId: id,
      userId: user.id,
    });

    return await this.statisticsService.getConditionalStatistics(
      id,
      request,
      parseOptionalBoolean(includePauses),
      parseOptionalBoolean(includeSessionGaps),
    );
  }
}
