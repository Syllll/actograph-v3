import { IsEntityId } from '../dtos/is-entity-id';
import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Post,
  Param,
  Patch,
  Delete,
  Query,
  Req,
  UseGuards,
  NotFoundException,
  ParseIntPipe,
  BadRequestException,
} from '@nestjs/common';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { allMainUsers, UserRoleEnum } from '@users/utils/user-role.enum';
import { Roles } from '@users/utils/roles.decorator';
import { BaseController } from '@utils/controllers/base.controller';
import { ObservationService } from '../services/observation/index.service';
import { ProtocolService } from '../services/protocol/index.service';
import { ReadingService } from '../services/reading.service';
import { ActivityGraphService } from '../services/activity-graph.service';
import { UserRolesGuard } from '@users/guards/user-roles.guard';
import { SearchQueryParams, ISearchQueryParams } from '@utils/decorators';
import { ParseEnumArrayPipe, ParseFilterPipe } from '@utils/pipes';
import { IPaginationOutput } from '@utils/repositories/base.repositories';
import {
  OBSERVATION_PROFILES,
  ObservationModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
} from '@actograph/core';
import {
  Protocol,
  ProtocolItem,
  IGraphPreferences,
} from '../entities/protocol.entity';
import {
  IsArray,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsEnum,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { UpdateProtocolItemGraphPreferencesDto } from '../dtos/protocol-item-graph-preferences.dto';
import { CloneProtocolDto } from '../dtos/clone-protocol.dto';

class AddProtocolItemDto {
  @IsNotEmpty()
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(ProtocolItemActionEnum)
  action?: ProtocolItemActionEnum;

  @IsOptional()
  @IsString()
  type?: ProtocolItemTypeEnum;

  @IsOptional()
  @IsObject()
  meta?: Record<string, any>;

  @IsNotEmpty()
  @IsEntityId()
  protocolId!: number;

  @IsOptional()
  @IsString()
  parentId?: string;

  @IsOptional()
  @IsNumber()
  order?: number;

  @IsOptional()
  @IsObject()
  graphPreferences?: IGraphPreferences;
}

class EditProtocolItemDto {
  @IsNotEmpty()
  @IsString()
  id!: string;

  @IsNotEmpty()
  @IsEntityId()
  protocolId!: number;

  @IsOptional()
  @IsNumber()
  order?: number;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(ProtocolItemActionEnum)
  action?: ProtocolItemActionEnum;

  @IsOptional()
  @IsString()
  type?: ProtocolItemTypeEnum;

  @IsOptional()
  @IsObject()
  meta?: Record<string, any>;
}

class RenameCategoryGroupDto {
  @IsNotEmpty()
  @IsEntityId()
  protocolId!: number;

  @IsNotEmpty()
  @IsString()
  from!: string;

  @IsNotEmpty()
  @IsString()
  to!: string;
}

class StateEndDesignationDto {
  @IsNotEmpty()
  @IsString()
  categoryId!: string;

  @IsNotEmpty()
  @IsString()
  observableId!: string;
}

class ApplyProfileDto {
  @IsNotEmpty()
  @IsEntityId()
  protocolId!: number;

  @IsIn(OBSERVATION_PROFILES as unknown as string[])
  profile!: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StateEndDesignationDto)
  stateEnds?: StateEndDesignationDto[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  newStateEndCategoryIds?: string[];
}

class RemoveProfileDto {
  @IsNotEmpty()
  @IsEntityId()
  protocolId!: number;
}

@Controller('observations/protocols')
export class ProtocolController extends BaseController {
  constructor(
    private readonly observationService: ObservationService,
    private readonly protocolService: ProtocolService,
    private readonly readingService: ReadingService,
    private readonly activityGraphService: ActivityGraphService,
  ) {
    super();
  }

  /**
   * Clone un protocole d'une observation source vers une observation cible.
   * Route déclarée AVANT les routes avec paramètres dynamiques (important pour le routage NestJS).
   */
  @Post('clone')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User, ...allMainUsers)
  async cloneProtocol(@Req() req: any, @Body() body: CloneProtocolDto) {
    const user = req.user;

    // Vérifier que source et cible sont différentes
    if (body.sourceObservationId === body.targetObservationId) {
      throw new BadRequestException(
        'Source and target observations must be different',
      );
    }

    // Vérifier l'accès à l'observation source
    await this.observationService.check.canUserAccessObservation({
      observationId: body.sourceObservationId,
      userId: user.id,
    });

    // Vérifier l'accès à l'observation cible
    await this.observationService.check.canUserAccessObservation({
      observationId: body.targetObservationId,
      userId: user.id,
    });

    // Récupérer l'observation source avec son protocole
    const sourceObservation = await this.observationService.findOne(
      body.sourceObservationId,
      { relations: ['protocol'] },
    );

    if (!sourceObservation || !sourceObservation.protocol) {
      throw new NotFoundException('Source observation or protocol not found');
    }

    // Cloner le protocole
    const cloned = await this.protocolService.clone({
      protocolId: sourceObservation.protocol.id,
      observationIdToCopyTo: body.targetObservationId,
      newUserId: user.id,
    });

    return cloned;
  }

  /**
   * IMPORTANT: Route plus spécifique déclarée AVANT item/:id pour éviter
   * que PATCH item/:id n'intercepte les requêtes graph-preferences (bug 3.2)
   */
  @Patch('item/:protocolId/:itemId/graph-preferences')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async updateItemGraphPreferences(
    @Param('protocolId', ParseIntPipe) protocolId: number,
    @Param('itemId') itemId: string,
    @Body() body: UpdateProtocolItemGraphPreferencesDto,
    @Req() req: any,
  ) {
    const user = req.user;
    const protocol = await this.protocolService.findOne(protocolId, {
      relations: ['observation'],
    });
    if (!protocol?.observation) {
      throw new NotFoundException('Protocol not found');
    }
    await this.observationService.check.canUserAccessObservation({
      observationId: protocol.observation.id,
      userId: user.id,
    });

    return await this.protocolService.items.updateItemGraphPreferences({
      protocolId: protocolId,
      itemId,
      preferences: body,
    });
  }

  @Delete('item/:protocolId/:itemId')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async deleteProtocolItem(
    @Param('protocolId', ParseIntPipe) protocolId: number,
    @Param('itemId') itemId: string,
    @Req() req: any,
  ) {
    const user = req.user;
    const protocol = await this.protocolService.findOne(protocolId, {
      relations: ['observation'],
    });
    if (!protocol?.observation || !protocol.id) {
      throw new NotFoundException('Protocol not found');
    }
    // Can the user access the protocol?
    await this.observationService.check.canUserAccessObservation({
      observationId: protocol.observation.id,
      userId: user.id,
    });

    await this.protocolService.items.removeItem({
      protocolId: protocol.id,
      itemId: itemId,
    });
  }

  @Patch('item/:id')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async editProtocolItem(
    @Param('id') id: string,
    @Body() body: EditProtocolItemDto,
    @Req() req: any,
  ) {
    const user = req.user;
    const protocol = await this.protocolService.findOne(body.protocolId, {
      relations: ['observation'],
    });
    if (!protocol?.observation) {
      throw new NotFoundException('Protocol not found');
    }
    // Can the user access the protocol?
    await this.observationService.check.canUserAccessObservation({
      observationId: protocol.observation.id,
      userId: user.id,
    });

    let output: ProtocolItem;

    if (body.type === ProtocolItemTypeEnum.Category) {
      /**
       * IMPORTANT: Mise à jour partielle des catégories
       *
       * Pour éviter d'écraser les valeurs existantes lors d'une mise à jour partielle
       * (ex: mise à jour uniquement de la position dans meta), on ne passe que les
       * champs qui sont explicitement fournis dans le body (pas undefined).
       *
       * Cela garantit que :
       * - Les champs non fournis (undefined) ne sont pas envoyés au service
       * - Les valeurs existantes (nom, description, action, etc.) sont préservées
       * - Seuls les champs fournis sont mis à jour
       *
       * Exemple : Si on envoie seulement { meta: { position: { x: 100, y: 200 } } },
       * le nom, la description et les autres champs restent inchangés.
       */
      const categoryUpdates: any = {
        protocolId: body.protocolId,
        categoryId: id,
      };
      if (body.name !== undefined) categoryUpdates.name = body.name;
      if (body.description !== undefined)
        categoryUpdates.description = body.description;
      if (body.action !== undefined) categoryUpdates.action = body.action;
      if (body.order !== undefined) categoryUpdates.order = body.order;
      if (body.meta !== undefined) categoryUpdates.meta = body.meta;

      output = await this.protocolService.items.editCategory(categoryUpdates);
    } else if (body.type === ProtocolItemTypeEnum.Observable) {
      /**
       * Même mise à jour partielle que pour les catégories : ne passer que les
       * champs fournis. Sans ça, `description` (pourtant dans le DTO) n'était
       * jamais persistée à l'édition d'un observable.
       */
      const observableUpdates: {
        protocolId: number;
        observableId: string;
        name?: string;
        description?: string;
        order?: number;
      } = {
        protocolId: body.protocolId,
        observableId: id,
      };
      if (body.name !== undefined) observableUpdates.name = body.name;
      if (body.description !== undefined) {
        observableUpdates.description = body.description;
      }
      if (body.order !== undefined) observableUpdates.order = body.order;

      output = await this.protocolService.items.editObservable(
        observableUpdates,
      );
    } else {
      throw new BadRequestException('Invalid item type');
    }

    return output;
  }

  /**
   * Renomme un groupe de catégories (meta.group, cibles d'arrière-plan et
   * observation.meta.categoryGroups) en une transaction.
   */
  @Post('category-groups/rename')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async renameCategoryGroup(
    @Body() body: RenameCategoryGroupDto,
    @Req() req: any,
  ) {
    const user = req.user;
    const protocol = await this.protocolService.findOne(body.protocolId, {
      relations: ['observation'],
    });
    if (!protocol?.observation) {
      throw new NotFoundException('Protocol not found');
    }
    await this.observationService.check.canUserAccessObservation({
      observationId: protocol.observation.id,
      userId: user.id,
    });
    return await this.protocolService.items.renameCategoryGroup({
      protocolId: body.protocolId,
      from: body.from,
      to: body.to,
    });
  }

  /**
   * Applique un profil à la chronique du protocole (meta, frises, observables
   * de fin désignés ou créés) en une transaction. Les réglages écrasés sont
   * gardés dans `meta.profilePrevious` ; refusé pendant un enregistrement.
   */
  @Post('apply-profile')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async applyProfile(@Body() body: ApplyProfileDto, @Req() req: any) {
    const user = req.user;
    const protocol = await this.protocolService.findOne(body.protocolId, {
      relations: ['observation'],
    });
    if (!protocol?.observation) {
      throw new NotFoundException('Protocol not found');
    }
    await this.observationService.check.canUserAccessObservation({
      observationId: protocol.observation.id,
      userId: user.id,
    });
    if (protocol.observation.mode === ObservationModeEnum.Chronometer) {
      throw new BadRequestException(
        'Le modèle est réservé aux chroniques en mode calendrier.',
      );
    }
    return await this.protocolService.items.applyProfile({
      protocolId: body.protocolId,
      profile: body.profile,
      stateEnds: body.stateEnds,
      newStateEndCategoryIds: body.newStateEndCategoryIds,
    });
  }

  /**
   * Retire le profil de la chronique du protocole et rétablit les réglages
   * sauvegardés à l'application, en une transaction. Le protocole est gardé.
   */
  @Post('remove-profile')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async removeProfile(@Body() body: RemoveProfileDto, @Req() req: any) {
    const user = req.user;
    const protocol = await this.protocolService.findOne(body.protocolId, {
      relations: ['observation'],
    });
    if (!protocol?.observation) {
      throw new NotFoundException('Protocol not found');
    }
    await this.observationService.check.canUserAccessObservation({
      observationId: protocol.observation.id,
      userId: user.id,
    });
    return await this.protocolService.items.removeProfile({
      protocolId: body.protocolId,
    });
  }

  @Get('item/:protocolId/:itemId/graph-preferences')
  @UseGuards(JwtAuthGuard)
  async getItemGraphPreferences(
    @Param('protocolId', ParseIntPipe) protocolId: number,
    @Param('itemId') itemId: string,
    @Req() req: any,
  ): Promise<IGraphPreferences | null> {
    const user = req.user;
    const protocol = await this.protocolService.findOne(protocolId, {
      relations: ['observation'],
    });
    if (!protocol?.observation) {
      throw new NotFoundException('Protocol not found');
    }
    // Can the user access the protocol?
    await this.observationService.check.canUserAccessObservation({
      observationId: protocol.observation.id,
      userId: user.id,
    });

    return await this.protocolService.items.getItemGraphPreferences({
      protocolId: protocolId,
      itemId,
    });
  }

  @Get(
    'observable/:protocolId/:observableId/graph-preferences-with-inheritance',
  )
  @UseGuards(JwtAuthGuard)
  async getObservableGraphPreferencesWithInheritance(
    @Param('protocolId', ParseIntPipe) protocolId: number,
    @Param('observableId') observableId: string,
    @Req() req: any,
  ): Promise<IGraphPreferences | null> {
    const user = req.user;
    const protocol = await this.protocolService.findOne(protocolId, {
      relations: ['observation'],
    });
    if (!protocol?.observation) {
      throw new NotFoundException('Protocol not found');
    }
    // Can the user access the protocol?
    await this.observationService.check.canUserAccessObservation({
      observationId: protocol.observation.id,
      userId: user.id,
    });

    return await this.protocolService.items.getObservableGraphPreferencesWithInheritance(
      {
        protocolId: protocolId,
        observableId,
      },
    );
  }

  // Post to add a new protocol item
  @Post('item')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async addProtocolItem(@Body() body: AddProtocolItemDto, @Req() req: any) {
    const user = req.user;
    const protocol = await this.protocolService.findOne(body.protocolId, {
      relations: ['observation'],
    });
    if (!protocol?.observation) {
      throw new NotFoundException('Protocol not found');
    }
    // Can the user access the protocol?
    await this.observationService.check.canUserAccessObservation({
      observationId: protocol.observation.id,
      userId: user.id,
    });

    let output: ProtocolItem;

    if (body.type === ProtocolItemTypeEnum.Category) {
      output = await this.protocolService.items.addCategory({
        protocolId: body.protocolId,
        name: body.name,
        description: body.description,
        action: body.action,
        order: body.order ?? 0,
        meta: body.meta,
        graphPreferences: body.graphPreferences,
      });
    } else if (body.type === ProtocolItemTypeEnum.Observable) {
      if (!body.parentId) {
        throw new BadRequestException(
          'Parent ID is required for observable items',
        );
      }

      output = await this.protocolService.items.addObservable({
        protocolId: body.protocolId,
        name: body.name,
        description: body.description,
        order: body.order ?? 0,
        categoryId: body.parentId,
        action: body.action,
        graphPreferences: body.graphPreferences,
      });
    } else {
      throw new BadRequestException('Invalid item type');
    }

    return output;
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
  ): Promise<IPaginationOutput<Protocol>> {
    const user = req.user;
    const results = await this.protocolService.find.findAndPaginateWithOptions(
      {
        limit: searchQueryParams.limit,
        offset: searchQueryParams.offset,
        orderBy: searchQueryParams.orderBy,
        order: searchQueryParams.order,
        relations,
      },
      {
        searchString: searchString,
        userId: user.id,
      },
    );

    return results;
  }

  @Get('/from-observation/:observationId')
  @UseGuards(JwtAuthGuard, UserRolesGuard)
  @Roles(UserRoleEnum.User)
  async findOneFromObservationId(
    @Param('observationId', ParseIntPipe) observationId: number,
    @Query(
      'includes',
      new ParseEnumArrayPipe({
        type: ['observation'],
        separator: ',',
      }),
    )
    relations: string[] = [],
    @Req() req: any,
  ) {
    const user = req.user;

    await this.observationService.check.canUserAccessObservation({
      observationId,
      userId: user.id,
    });

    const p = await this.protocolService.find.findOneFromObservation(
      observationId,
      {
        relations,
      },
    );
    return p;
  }
}
