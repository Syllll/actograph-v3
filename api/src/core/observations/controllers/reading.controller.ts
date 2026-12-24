import { IsEntityId } from '../dtos/is-entity-id';
import { IsReadingName } from '../dtos/is-reading-name';
import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Post,
  Patch,
  Query,
  Req,
  UseGuards,
  NotFoundException,
  forwardRef,
  Inject,
  ParseIntPipe,
  ValidationPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import { Roles } from '@users/utils/roles.decorator';
import { BaseController } from '@utils/controllers/base.controller';
import { UserService } from 'src/core/users/services/user.service';
import { ObservationService } from '../services/observation/index.service';
import { ProtocolService } from '../services/protocol/index.service';
import { ReadingService } from '../services/reading.service';
import { WithListObservation } from '../services/observation/list-meta';
import { ActivityGraphService } from '../services/activity-graph.service';
import { IPaginationOutput } from '@utils/repositories/base.repositories';
import { UserRolesGuard } from '@users/guards/user-roles.guard';
import { SearchQueryParams, ISearchQueryParams } from '@utils/decorators';
import { ParseEnumArrayPipe, ParseFilterPipe } from '@utils/pipes';
import { Reading } from '../entities/reading.entity';
import { ReadingTypeEnum } from '@actograph/core';
import {
  IsArray,
  IsNotEmpty,
  IsInt,
  Min,
  Max,
  ValidateNested,
  IsEnum,
  IsString,
  IsOptional,
  IsDateString,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateReadingDto {
  @IsString()
  @IsOptional()
  tempId?: string | null;

  @IsReadingName()
  name?: string | null;

  @IsString()
  @IsOptional()
  description?: string | null;

  @IsEnum(ReadingTypeEnum)
  @IsNotEmpty()
  type!: ReadingTypeEnum;

  @IsDateString()
  @IsNotEmpty()
  dateTime!: Date;

  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  @IsOptional()
  sortOrder?: number | null;

  @IsDateString()
  @IsOptional()
  createdAt?: Date;

  @IsDateString()
  @IsOptional()
  updatedAt?: Date;
}

export class UpdateReadingDto {
  @IsEntityId()
  @IsOptional()
  id?: number;

  @IsString()
  @IsOptional()
  tempId?: string | null;

  @IsReadingName()
  name?: string | null;

  @IsString()
  @IsOptional()
  description?: string | null;

  @IsEnum(ReadingTypeEnum)
  @IsNotEmpty()
  type!: ReadingTypeEnum;

  @IsDateString()
  @IsNotEmpty()
  dateTime!: string; // Changed from Date to string since @IsDateString() expects a string

  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  @IsOptional()
  sortOrder?: number | null;
}

export class CreateReadingsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateReadingDto)
  readings!: CreateReadingDto[];

  @IsEntityId()
  @IsNotEmpty()
  observationId!: number;
}

export class UpdateReadingsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateReadingDto)
  readings!: UpdateReadingDto[];

  @IsEntityId()
  @IsNotEmpty()
  observationId!: number;
}

/**
 * Lot de relevés écrit en une transaction (édition d'une plage) :
 * suppressions, puis mises à jour, puis créations.
 */
export class BatchReadingsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateReadingDto)
  @IsOptional()
  create?: CreateReadingDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateReadingDto)
  @IsOptional()
  update?: UpdateReadingDto[];

  @IsArray()
  @IsEntityId(true)
  @IsOptional()
  delete?: number[];

  @IsEntityId()
  @IsNotEmpty()
  observationId!: number;
}

class DeleteReadingsDto {
  @IsArray()
  @IsEntityId(true)
  ids!: number[];

  @IsEntityId()
  @IsNotEmpty()
  observationId!: number;
}

@Controller('observations/readings')
export class ReadingController extends BaseController {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly observationService: ObservationService,
    private readonly protocolService: ProtocolService,
    private readonly readingService: ReadingService,
    private readonly activityGraphService: ActivityGraphService,
  ) {
    super();
  }

  @Get('paginate')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async getWithPagination(
    @Req() req: any,
    @SearchQueryParams() searchQueryParams: ISearchQueryParams,
    @Query(
      'includes',
      new ParseEnumArrayPipe({
        type: ['observation'],
        separator: ',',
      }),
    )
    relations: string[] = [],
    @Query('searchString', new DefaultValuePipe('*'), ParseFilterPipe)
    searchString: string,
    @Query('observationId', ParseIntPipe)
    observationId: number,
  ): Promise<IPaginationOutput<WithListObservation<Reading>>> {
    const user = req.user;

    await this.observationService.check.canUserAccessObservation({
      observationId,
      userId: user.id,
    });

    const results = await this.readingService.findAndPaginateWithOptions(
      {
        limit: searchQueryParams.limit,
        offset: searchQueryParams.offset,
        orderBy: searchQueryParams.orderBy,
        order: searchQueryParams.order,
        relations,
      },
      {
        searchString: searchString,
        observationId,
      },
    );

    return results;
  }

  @Post()
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async createMany(
    @Body(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    body: CreateReadingsDto,
    @Req() req: any,
  ) {
    const user = req.user;

    await this.observationService.check.canUserAccessObservation({
      observationId: body.observationId,
      userId: user.id,
    });

    return this.readingService.createMany(
      body.readings.map((reading) => ({
        ...reading,
        observationId: body.observationId,
      })),
    );
  }

  @Patch()
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async updateMany(
    @Body(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    body: UpdateReadingsDto,
    @Req() req: any,
  ) {
    const user = req.user;

    // Check if user can access observation
    await this.observationService.check.canUserAccessObservation({
      observationId: body.observationId,
      userId: user.id,
    });

    // updateMany checks every persisted ID against the locked observation.
    const readingsWithId = body.readings.filter((r) => r.id);
    if (!readingsWithId.length) return [];
    if (
      new Set(readingsWithId.map((r) => r.id)).size !== readingsWithId.length
    ) {
      throw new NotFoundException('Some readings were not found');
    }

    // Update the readings
    // Only update readings that have an id (persisted readings)
    // Convert dateTime strings to Date objects for the service
    return this.readingService.updateMany(
      readingsWithId.map((reading) => ({
        ...reading,
        // dateTime is already a string from the DTO (@IsDateString()), convert to Date
        dateTime: new Date(reading.dateTime),
      })),
      body.observationId,
    );
  }

  /**
   * Écrit un lot de relevés en une seule transaction : tout ou rien.
   */
  @Post('batch')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async applyBatch(
    @Body(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    body: BatchReadingsDto,
    @Req() req: any,
  ) {
    const user = req.user;

    await this.observationService.check.canUserAccessObservation({
      observationId: body.observationId,
      userId: user.id,
    });

    // Identifiants requis et uniques : vérifiés par le service, dans la transaction.
    const update = body.update ?? [];
    return this.readingService.applyBatch({
      observationId: body.observationId,
      create: body.create ?? [],
      update: update.map((reading) => ({
        ...reading,
        dateTime: new Date(reading.dateTime),
      })),
      deleteIds: body.delete ?? [],
    });
  }

  /**
   * Delete many readings, we use a POST request because it's easier to send an array of ids
   */
  @Post('delete')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async deleteMany(@Body() body: DeleteReadingsDto, @Req() req: any) {
    const user = req.user;

    await this.observationService.check.canUserAccessObservation({
      observationId: body.observationId,
      userId: user.id,
    });

    return this.readingService.removeMany(body.ids, body.observationId);
  }
}
