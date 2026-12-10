import {
  DateModeEnum,
  License,
  LicenseTypeEnum,
} from '@core/security/entities/license.entity';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { BaseService } from '@utils/services/base.service';
import {
  Observation,
} from '../../entities/observation.entity';
import {
  ObservationType,
  ObservationModeEnum,
  autoCorrectReadings,
  ProtocolItemTypeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  type IGraphPreferences,
  resolvePortableGraphPreferencesOnImport,
} from '@actograph/core';
import { ObservationRepository } from '../../repositories/obsavation.repository';
import {
  IConditions,
  IPaginationOptions,
  IPaginationOutput,
  OperatorEnum,
  TypeEnum,
} from '@utils/repositories/base.repositories';
import { Find } from './find';
import { Check } from './check';
import { ActivityGraphService } from '../activity-graph.service';
import { ProtocolService } from '../protocol/index.service';
import { ReadingService } from '../reading.service';
import { Example } from './example';
import { Export } from './export';
import { Import } from './import';
import { Protocol, ProtocolItem } from '../../entities/protocol.entity';
import { Reading } from '../../entities/reading.entity';
import { ActivityGraph } from '../../entities/activity-graph.entity';
import { In, IsNull } from 'typeorm';
import {
  lockActiveObservationWrite,
  withObservationWriteLocks,
} from '../observation-write-lock';
import { mergeProtocolItems } from './merge-protocol-items';

@Injectable()
export class ObservationService extends BaseService<
  Observation,
  ObservationRepository
> {
  public find: Find;
  public check: Check;
  public example: Example;
  public export: Export;
  public import: Import;

  constructor(
    @InjectRepository(ObservationRepository)
    private readonly observationRepository: ObservationRepository,
    private readonly protocolService: ProtocolService,
    private readonly activityGraphService: ActivityGraphService,
    private readonly readingService: ReadingService,
  ) {
    super(observationRepository);

    this.find = new Find(this, observationRepository);
    this.check = new Check(this);
    this.example = new Example(
      this,
      observationRepository,
      this.protocolService,
      this.readingService,
      this.activityGraphService,
    );
    this.export = new Export(
      this,
      observationRepository,
      this.protocolService,
      this.readingService,
    );
    this.import = new Import(this);
  }

  public async update(id: number, updateData: Partial<Observation>): Promise<Observation> {
    if (!(await this.findOne(id))) {
      throw new NotFoundException('Observation not found');
    }
    return withObservationWriteLocks(
      this.observationRepository.manager.connection,
      [id],
      () => this.observationRepository.manager.transaction(async (manager) => {
        await lockActiveObservationWrite(manager, id);
        const result = await manager.update(
          Observation,
          { id, deletedAt: IsNull() },
          updateData,
        );
        if (result.affected === 0) {
          throw new NotFoundException('Observation not found');
        }
        const updatedObservation = await manager.findOneBy(Observation, { id });
        if (!updatedObservation) {
          throw new NotFoundException('Observation not found');
        }
        return updatedObservation;
      }),
    );
  }

  public async remove(id: number) {
    const observation = await this.findOne(id, {
      relations: ['protocol', 'activityGraph'],
    });
    if (!observation) {
      throw new NotFoundException('Observation not found');
    }

    // Remove the protocol
    if (observation.protocol) {
      await this.protocolService.delete(observation.protocol.id);
    }

    // Remove the activity graph
    if (observation.activityGraph) {
      await this.activityGraphService.delete(observation.activityGraph.id);
    }

    // Remove the readings if any
    await this.readingService.removeAllForObservation(<number>observation.id);
  }

  public override async delete(id: number): Promise<Observation | undefined> {
    return withObservationWriteLocks(
      this.observationRepository.manager.connection,
      [id],
      () =>
        this.observationRepository.manager.transaction(async (manager) => {
          await lockActiveObservationWrite(manager, id);
          const observation = await manager.findOne(Observation, {
            where: { id },
          });
          if (!observation) {
            throw new NotFoundException('Observation not found');
          }

          // Every write uses the transaction manager: a failed child or observation
          // deletion must leave the entire chronicle available for retry.
          const childrenCriteria = {
            observation: { id },
            deletedAt: IsNull(),
          };
          await manager.softDelete(Reading, childrenCriteria);
          await manager.softDelete(Protocol, childrenCriteria);
          await manager.softDelete(ActivityGraph, childrenCriteria);
          await manager.softDelete(Observation, id);
          return observation;
        }),
    );
  }

  public async clone(observationId: number, newUserId: number) {
    const observation = await this.findOne(observationId, {
      relations: ['protocol', 'activityGraph'],
    });
    if (!observation || !observation.id) {
      throw new NotFoundException('Observation not found');
    }

    // Find observation with same name
    const sameNameObservationsCount =
      await this.find.findObservationsCountWithSameName({
        userId: newUserId,
        name: observation.name ?? '',
      });
    let clonedObservationName = `${observation.name}`;
    if (sameNameObservationsCount > 0) {
      clonedObservationName = `${observation.name} (${
        sameNameObservationsCount + 1
      })`;
    }

    const {
      id: _sourceId,
      protocol: _sourceProtocol,
      activityGraph: _sourceActivityGraph,
      createdAt: _sourceCreatedAt,
      updatedAt: _sourceUpdatedAt,
      deletedAt: _sourceDeletedAt,
      ...observationFields
    } = observation;

    const _clonedObservation = this.observationRepository.create({
      ...observationFields,
      user: {
        id: newUserId,
      },
      type: ObservationType.Normal,
      exampleKey: null,
      name: clonedObservationName,
    });
    const clonedObservation = await this.observationRepository.save(
      _clonedObservation,
    );

    // Clone the protocol
    if (observation.protocol) {
      await this.protocolService.clone({
        protocolId: observation.protocol.id,
        observationIdToCopyTo: clonedObservation.id,
        newUserId: newUserId,
      });
    }

    // Clone the activity graph
    if (observation.activityGraph) {
      await this.activityGraphService.clone({
        activityGraphId: observation.activityGraph.id,
        observationIdToCopyTo: clonedObservation.id,
      });
    }

    // Clone the readings
    await this.readingService.cloneAndAttributeToObservation({
      observationIdToCopyFrom: observation.id,
      observationIdToCopyTo: clonedObservation.id,
      // Pour les chroniques exemples, recale les relevés démo sur "maintenant"
      // afin que les relevés ajoutés ensuite par l'utilisateur (horodatés en
      // temps réel) tombent juste après, plutôt qu'à des mois/années d'écart.
      rebaseLastReadingToNow: observation.type === ObservationType.Example,
    });

    return clonedObservation;
  }

  public async create(options: {
    userId: number;
    name: string;
    description?: string;
    videoPath?: string;
    mode?: ObservationModeEnum;
    meta?: Record<string, any>;
    protocol?: {
      name?: string;
      description?: string;
      categories?: {
        name: string;
        description?: string;
        action?: string;
        meta?: Record<string, any>;
        graphPreferences?: IGraphPreferences;
        observables?: {
          name: string;
          description?: string;
          action?: string;
          meta?: Record<string, any>;
          order?: number;
          graphPreferences?: IGraphPreferences;
        }[];
      }[];
    };
    readings?: {
      name: string;
      type: ReadingTypeEnum;
      dateTime: Date;
      sortOrder?: number | null;
    }[];
    activityGraph?: {};
  }) {
    const observation = this.observationRepository.create({
      user: {
        id: options.userId,
      },
      name: options.name ?? 'Nouvelle observation',
      description: options.description,
      videoPath: options.videoPath,
      mode: options.mode,
      meta: options.meta ?? null,
      type: ObservationType.Normal,
    });

    const savedObservation = await this.observationRepository.save(observation);

    // Create the protocol
    if (options.protocol) {
      const protocol = await this.protocolService.create({
        observationId: savedObservation.id,
        name: options.protocol.name ?? 'Protocol - ' + savedObservation.name,
        description: options.protocol.description,
      });

      // Create the categories
      if (options.protocol.categories) {
        let categoryOrder = 0;
        const createdCategories: Array<{
          id: string;
          sourceGraphPreferences?: IGraphPreferences;
        }> = [];

        for (const category of options.protocol.categories) {
          const sourceGraphPreferences = category.graphPreferences
            ? { ...category.graphPreferences }
            : undefined;
          const graphPreferencesForCreate = sourceGraphPreferences
            ? {
                ...sourceGraphPreferences,
                supportCategoryId: undefined,
                supportCategoryName: undefined,
              }
            : undefined;
          const hasGraphPreferencesForCreate =
            graphPreferencesForCreate &&
            Object.values(graphPreferencesForCreate).some(
              (value) => value !== undefined && value !== null,
            );

          const savedCategory = await this.protocolService.items.addCategory({
            protocolId: protocol.id,
            name: category.name,
            description: category.description,
            action: category.action as ProtocolItemActionEnum | undefined,
            meta: category.meta,
            graphPreferences: hasGraphPreferencesForCreate
              ? graphPreferencesForCreate
              : undefined,
            order: categoryOrder,
          });

          createdCategories.push({
            id: savedCategory.id,
            sourceGraphPreferences,
          });

          categoryOrder++;

          if (category.observables) {
            let observableOrder = 0;
            for (const observable of category.observables) {
              await this.protocolService.items.addObservable({
                protocolId: protocol.id,
                categoryId: savedCategory.id,
                name: observable.name,
                description: observable.description,
                action: observable.action as ProtocolItemActionEnum | undefined,
                meta: observable.meta,
                graphPreferences: observable.graphPreferences,
                order: observable.order ?? observableOrder,
              });
              observableOrder++;
            }
          }
        }

        const categoryNameToId = new Map(
          options.protocol.categories.flatMap((category, index) => {
            const id = createdCategories[index]?.id;
            return id ? [[category.name, id] as const] : [];
          }),
        );

        for (const created of createdCategories) {
          const resolved = resolvePortableGraphPreferencesOnImport(
            created.sourceGraphPreferences,
            categoryNameToId,
          );

          if (resolved?.supportCategoryId) {
            await this.protocolService.items.updateItemGraphPreferences({
              protocolId: protocol.id,
              itemId: created.id,
              preferences: {
                supportCategoryId: resolved.supportCategoryId,
              },
            });
          }
        }
      }
    }

    // Create the readings
    if (options.readings) {
      await this.readingService.createMany(
        options.readings.map((r) => {
          return {
            ...r,
            observationId: savedObservation.id,
          };
        }),
      );
    }

    // Create the activity graph
    if (options.activityGraph) {
      await this.activityGraphService.create({
        observationId: savedObservation.id,
      });
    }

    return savedObservation;
  }

  public async merge(options: {
    userId: number;
    sourceObservationId1: number;
    sourceObservationId2: number;
    name: string;
    description?: string;
  }): Promise<Observation> {
    const { userId, sourceObservationId1, sourceObservationId2 } = options;
    const sourceIds = [sourceObservationId1, sourceObservationId2];
    const connection = this.observationRepository.manager.connection;

    return withObservationWriteLocks(connection, sourceIds, () =>
      connection.transaction(async (manager) => {
        const owners = await manager.find(Observation, {
          where: { id: In(sourceIds) },
          relations: ['user'],
          select: { id: true, user: { id: true } },
        });
        if (owners.length !== new Set(sourceIds).size) {
          throw new NotFoundException('One or both observations not found');
        }
        if (owners.some((owner) => owner.user?.id !== userId)) {
          throw new UnauthorizedException('You cannot merge observations you do not own');
        }
        if (sourceObservationId1 === sourceObservationId2) {
          throw new BadRequestException('Cannot merge an observation with itself');
        }

        // Lock in ID order so concurrent merges can read consistent sources.
        for (const id of [...sourceIds].sort((a, b) => a - b)) {
          await lockActiveObservationWrite(manager, id);
        }

        const sources = await manager.find(Observation, {
          where: { id: In(sourceIds) },
          relations: ['protocol', 'readings', 'user'],
        });
        const left = sources.find((observation) => observation.id === sourceObservationId1);
        const right = sources.find((observation) => observation.id === sourceObservationId2);
        if (!left || !right) {
          throw new NotFoundException('One or both observations not found');
        }
        if (left.user?.id !== userId || right.user?.id !== userId) {
          throw new UnauthorizedException('You cannot merge observations you do not own');
        }

        const sourceReadings = [...(left.readings ?? []), ...(right.readings ?? [])];
        if (sourceReadings.some((reading) => !Number.isFinite(reading.dateTime?.getTime()))) {
          throw new BadRequestException('Correct invalid reading timestamps before merging observations');
        }
        sourceReadings.sort(
          (a, b) =>
            a.dateTime.getTime() - b.dateTime.getTime() ||
            (a.sortOrder ?? a.id) - (b.sortOrder ?? b.id) ||
            a.id - b.id,
        );
        const { correctedReadings } = autoCorrectReadings(
          sourceReadings.map(({ name, description, type, dateTime }) => ({
            name,
            description,
            type,
            dateTime,
          })),
          true,
        );

        const items = mergeProtocolItems(
          this.parseProtocolItems(left.protocol),
          this.parseProtocolItems(right.protocol),
        );
        const observation = await manager.save(
          Observation,
          manager.create(Observation, {
            user: { id: userId },
            name: options.name,
            description: options.description,
            type: ObservationType.Normal,
          }),
        );
        await manager.save(
          Protocol,
          manager.create(Protocol, {
            observation: { id: observation.id },
            name: 'Protocol - ' + observation.name,
            items: JSON.stringify(items),
          }),
        );
        await manager.save(
          ActivityGraph,
          manager.create(ActivityGraph, { observation: { id: observation.id } }),
        );
        if (correctedReadings.length) {
          const readings = correctedReadings.map((reading, index) =>
            manager.create(Reading, {
              observation: { id: observation.id },
              name: reading.name ?? null,
              description: reading.description ?? null,
              type: reading.type,
              dateTime: reading.dateTime,
              sortOrder: index,
            }),
          );
          await manager.save(Reading, readings, { chunk: 500 });
        }
        return observation;
      }),
    );
  }

  private parseProtocolItems(protocol?: Protocol): ProtocolItem[] {
    if (!protocol) return [];
    let items: unknown;
    try {
      items = JSON.parse(protocol.items);
    } catch {
      throw new BadRequestException('Un des protocoles à fusionner est illisible.');
    }
    const isProtocolItems = (value: unknown): value is ProtocolItem[] =>
      Array.isArray(value) &&
      value.every(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          (item.action == null || typeof item.action === 'string') &&
          (item.type === ProtocolItemTypeEnum.Category ||
            item.type === ProtocolItemTypeEnum.Observable) &&
          (item.children === undefined || isProtocolItems(item.children)),
      );
    if (!isProtocolItems(items)) {
      throw new BadRequestException('Un des protocoles à fusionner est illisible.');
    }
    return items;
  }
}
