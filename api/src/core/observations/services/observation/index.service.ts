import { omit } from '@utils/general/omit';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { BaseService } from '@utils/services/base.service';
import { Observation } from '../../entities/observation.entity';
import {
  ObservationType,
  ObservationModeEnum,
  ORIGINAL_READINGS_META_KEY,
  ProtocolItemTypeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  type IGraphPreferences,
  resolvePortableGraphPreferencesOnImport,
  normalizeProtocolItemAction,
  STATE_END_OBSERVABLE_ROLE,
} from '@actograph/core';
import { ObservationRepository } from '../../repositories/obsavation.repository';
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
import { EntityManager, In, IsNull } from 'typeorm';
import { isWebMode } from 'config/mode';
import {
  lockActiveObservationWrite,
  withObservationWriteLocks,
  withObservationWriteTransaction,
} from '../observation-write-lock';
import {
  assertObservationQuota,
  lockObservationOwner,
} from '../observation-quota';
import { mergeProtocolItems } from './merge-protocol-items';
import { mergeAnnotationsMeta } from './merge-annotations';
import {
  assertMergeable,
  mergeChronicleSettings,
  mustPlaceEndToEnd,
  readingsToMerge,
} from './merge-chronicle-settings';
import { computeEndToEndOffset, mergeSourceReadings } from './merge-readings';

interface CreateObservationOptions {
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
  activityGraph?: object;
}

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

  public async update(
    id: number,
    updateData: Partial<Observation>,
    { mergeMeta = false } = {},
  ): Promise<Observation> {
    if (!(await this.findOne(id))) {
      throw new NotFoundException('Observation not found');
    }
    return withObservationWriteLocks(
      this.observationRepository.manager.connection,
      [id],
      () =>
        this.observationRepository.manager.transaction(async (manager) => {
          await lockActiveObservationWrite(manager, id);
          let changes = updateData;
          if (mergeMeta && updateData.meta !== undefined) {
            // Patch against the latest committed values under the write lock.
            const current = await manager.findOneBy(Observation, { id });
            const original = current?.meta?.[ORIGINAL_READINGS_META_KEY];
            changes = {
              ...updateData,
              meta: {
                ...(current?.meta ?? {}),
                ...updateData.meta,
                // La copie d'origine s'écrit une fois : elle n'est jamais remplacée.
                ...(original != null
                  ? { [ORIGINAL_READINGS_META_KEY]: original }
                  : {}),
              },
            };
          }
          const result = await manager.update(
            Observation,
            { id, deletedAt: IsNull() },
            changes,
          );
          if (result.affected === 0) {
            throw new NotFoundException('Observation not found');
          }
          const updatedObservation = await manager.findOneBy(Observation, {
            id,
          });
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

  public override async delete(
    id: number,
    transaction?: EntityManager,
  ): Promise<Observation | undefined> {
    const remove = async (manager: EntityManager) => {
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
    };
    return transaction
      ? remove(transaction)
      : withObservationWriteTransaction(
          this.observationRepository.manager.connection,
          [id],
          remove,
        );
  }

  public async clone(observationId: number, newUserId: number) {
    if (!isWebMode()) return this.cloneObservation(observationId, newUserId);

    return withObservationWriteTransaction(
      this.observationRepository.manager.connection,
      [observationId],
      (manager) => this.cloneObservation(observationId, newUserId, manager),
    );
  }

  private async cloneObservation(
    observationId: number,
    newUserId: number,
    manager?: EntityManager,
  ) {
    const relations = ['protocol', 'activityGraph'];
    const repository =
      manager?.getRepository(Observation) ?? this.observationRepository;
    if (manager?.connection.options.type === 'postgres') {
      // Hold the owner row first, then a shared lock on the source across
      // protocol, graph and reading copies. Other clones may share this lock.
      await lockObservationOwner(manager, newUserId);
      const source = await manager
        .createQueryBuilder(Observation, 'source')
        .select('source.id')
        .where('source.id = :observationId', { observationId })
        .andWhere(
          '(source.user = :newUserId OR (source.user IS NULL AND source.type = :example))',
          {
            newUserId,
            example: ObservationType.Example,
          },
        )
        .setLock('pessimistic_read')
        .getOne();
      if (!source) throw new NotFoundException('Observation not found');
    }
    const observation = manager
      ? await repository.findOne({
          where: { id: observationId },
          relations: [...relations, 'user'],
        })
      : await this.findOne(observationId, { relations });
    if (!observation || !observation.id) {
      throw new NotFoundException('Observation not found');
    }

    if (manager) {
      const owned = observation.user?.id === newUserId;
      const example =
        observation.type === ObservationType.Example && !observation.user;
      if (!owned && !example)
        throw new NotFoundException('Observation not found');
      await assertObservationQuota(manager, newUserId);
    }

    // Find observation with same name
    const sameNameObservationsCount =
      await this.find.findObservationsCountWithSameName(
        { userId: newUserId, name: observation.name ?? '' },
        manager,
      );
    let clonedObservationName = `${observation.name}`;
    if (sameNameObservationsCount > 0) {
      clonedObservationName = `${observation.name} (${
        sameNameObservationsCount + 1
      })`;
    }

    const observationFields = omit(
      observation,
      'id',
      'protocol',
      'activityGraph',
      'createdAt',
      'updatedAt',
      'deletedAt',
    );

    const clonedObservation = await repository.save(
      repository.create({
        ...observationFields,
        user: {
          id: newUserId,
        },
        type: ObservationType.Normal,
        exampleKey: null,
        name: clonedObservationName,
      }),
    );

    // Clone the protocol
    if (observation.protocol) {
      await this.protocolService.clone(
        {
          protocolId: observation.protocol.id,
          observationIdToCopyTo: clonedObservation.id,
          newUserId: newUserId,
        },
        manager,
      );
    }

    // Clone the activity graph
    if (observation.activityGraph) {
      await this.activityGraphService.clone(
        {
          activityGraphId: observation.activityGraph.id,
          observationIdToCopyTo: clonedObservation.id,
        },
        manager,
      );
    }

    // Clone the readings
    await this.readingService.cloneAndAttributeToObservation(
      {
        observationIdToCopyFrom: observation.id,
        observationIdToCopyTo: clonedObservation.id,
        // Pour les chroniques exemples de démonstration, recale les relevés sur
        // "maintenant" afin que les relevés ajoutés ensuite par l'utilisateur
        // (horodatés en temps réel) tombent juste après. Un exemple daté
        // (Parcours) le désactive dans sa définition et garde ses dates.
        rebaseLastReadingToNow:
          observation.type === ObservationType.Example &&
          this.example.rebasesReadingsOnCopy(observation.exampleKey),
      },
      manager,
    );

    return clonedObservation;
  }

  public async create(
    options: CreateObservationOptions,
    { uniqueImportName = false } = {},
  ) {
    // Tout ou rien, sur le bureau comme sur le web : un import refusé en
    // cours de route ne laisse pas une chronique à moitié créée.
    return withObservationWriteTransaction(
      this.observationRepository.manager.connection,
      [],
      async (manager) => {
        if (isWebMode()) await assertObservationQuota(manager, options.userId);
        return this.createObservation(options, uniqueImportName, manager);
      },
    );
  }

  private async createObservation(
    options: CreateObservationOptions,
    uniqueImportName: boolean,
    manager?: EntityManager,
  ) {
    const repository =
      manager?.getRepository(Observation) ?? this.observationRepository;
    const name = uniqueImportName
      ? await this.find.generateUniqueImportName(
          options.name,
          options.userId,
          manager,
        )
      : options.name;
    const observation = repository.create({
      user: {
        id: options.userId,
      },
      name: name ?? 'Nouvelle observation',
      description: options.description,
      videoPath: options.videoPath,
      mode: options.mode,
      meta: options.meta ?? null,
      type: ObservationType.Normal,
    });

    const savedObservation = await repository.save(observation);

    // Create the protocol
    if (options.protocol) {
      const protocol = await this.protocolService.create(
        {
          observationId: savedObservation.id,
          name: options.protocol.name ?? 'Protocol - ' + savedObservation.name,
          description: options.protocol.description,
        },
        manager,
      );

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

          // Une catégorie devenue ponctuelle peut garder une fin explicite
          // sans effet : elle ne doit pas faire échouer l'import.
          const { explicitEnd, ...otherMeta } = category.meta ?? {};
          const isDiscrete =
            normalizeProtocolItemAction(category.action) ===
            ProtocolItemActionEnum.Discrete;
          const meta =
            isDiscrete && explicitEnd === true ? otherMeta : category.meta;

          const savedCategory = await this.protocolService.items.addCategory(
            {
              protocolId: protocol.id,
              name: category.name,
              description: category.description,
              action: category.action as ProtocolItemActionEnum | undefined,
              meta,
              // Le fichier contient déjà l'observable de fin.
              createStateEnd: !category.observables?.some(
                (observable) =>
                  observable.meta?.role === STATE_END_OBSERVABLE_ROLE,
              ),
              graphPreferences: hasGraphPreferencesForCreate
                ? graphPreferencesForCreate
                : undefined,
              order: categoryOrder,
            },
            manager,
          );

          createdCategories.push({
            id: savedCategory.id,
            sourceGraphPreferences,
          });

          categoryOrder++;

          if (category.observables) {
            let observableOrder = 0;
            for (const observable of category.observables) {
              await this.protocolService.items.addObservable(
                {
                  protocolId: protocol.id,
                  categoryId: savedCategory.id,
                  name: observable.name,
                  description: observable.description,
                  action: observable.action as
                    | ProtocolItemActionEnum
                    | undefined,
                  meta: observable.meta,
                  graphPreferences: observable.graphPreferences,
                  order: observable.order ?? observableOrder,
                },
                manager,
              );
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
            await this.protocolService.items.updateItemGraphPreferences(
              {
                protocolId: protocol.id,
                itemId: created.id,
                preferences: {
                  supportCategoryId: resolved.supportCategoryId,
                },
              },
              manager,
            );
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
        manager,
      );
    }

    // Create the activity graph
    if (options.activityGraph) {
      await this.activityGraphService.create(
        {
          observationId: savedObservation.id,
        },
        manager,
      );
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

    return withObservationWriteTransaction(
      connection,
      sourceIds,
      async (manager) => {
        const owners = await manager.find(Observation, {
          where: { id: In(sourceIds) },
          relations: ['user'],
          select: { id: true, user: { id: true } },
        });
        if (owners.length !== new Set(sourceIds).size) {
          throw new NotFoundException('One or both observations not found');
        }
        if (owners.some((owner) => owner.user?.id !== userId)) {
          if (isWebMode()) {
            throw new NotFoundException('One or both observations not found');
          }
          throw new UnauthorizedException(
            'You cannot merge observations you do not own',
          );
        }
        if (sourceObservationId1 === sourceObservationId2) {
          throw new BadRequestException(
            'Cannot merge an observation with itself',
          );
        }

        await assertObservationQuota(manager, userId);
        // Lock in ID order so concurrent merges can read consistent sources.
        for (const id of [...sourceIds].sort((a, b) => a - b)) {
          await lockActiveObservationWrite(manager, id);
        }

        const sources = await manager.find(Observation, {
          where: { id: In(sourceIds) },
          relations: ['protocol', 'readings', 'user'],
        });
        const left = sources.find(
          (observation) => observation.id === sourceObservationId1,
        );
        const right = sources.find(
          (observation) => observation.id === sourceObservationId2,
        );
        if (!left || !right) {
          throw new NotFoundException('One or both observations not found');
        }
        if (left.user?.id !== userId || right.user?.id !== userId) {
          if (isWebMode()) {
            throw new NotFoundException('One or both observations not found');
          }
          throw new UnauthorizedException(
            'You cannot merge observations you do not own',
          );
        }

        const sourceReadings = [
          ...(left.readings ?? []),
          ...(right.readings ?? []),
        ];
        if (
          sourceReadings.some(
            (reading) => !Number.isFinite(reading.dateTime?.getTime()),
          )
        ) {
          throw new BadRequestException(
            'Correct invalid reading timestamps before merging observations',
          );
        }
        const mergeSources = [left, right].map((source) => ({
          name: source.name,
          mode: source.mode,
          videoPath: source.videoPath,
          meta: source.meta,
          readings: source.readings ?? [],
        }));
        assertMergeable(mergeSources);
        const [leftReadings, rightReadings] = mergeSources.map(readingsToMerge);
        const offsetMs = mustPlaceEndToEnd(mergeSources)
          ? computeEndToEndOffset(leftReadings, rightReadings)
          : 0;
        const mergedReadings = mergeSourceReadings([
          leftReadings,
          rightReadings.map((reading) => ({
            ...reading,
            dateTime: new Date(reading.dateTime.getTime() + offsetMs),
          })),
        ]);

        const leftItems = this.parseProtocolItems(left.protocol);
        const rightItems = this.parseProtocolItems(right.protocol);
        const { items, leftIds, rightIds } = mergeProtocolItems(
          leftItems,
          rightItems,
        );
        const settings = mergeChronicleSettings(mergeSources);
        const annotationsMeta = mergeAnnotationsMeta(
          [
            { meta: left.meta, items: leftItems, itemIds: leftIds },
            {
              meta: right.meta,
              items: rightItems,
              itemIds: rightIds,
              offsetMs,
            },
          ],
          items,
        );
        const meta = { ...settings.meta, ...annotationsMeta };
        const observation = await manager.save(
          Observation,
          manager.create(Observation, {
            user: { id: userId },
            name: options.name,
            description: options.description,
            type: ObservationType.Normal,
            mode: settings.mode,
            videoPath: settings.videoPath,
            meta: Object.keys(meta).length ? meta : undefined,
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
          manager.create(ActivityGraph, {
            observation: { id: observation.id },
          }),
        );
        if (mergedReadings.length) {
          const readings = mergedReadings.map((reading, index) =>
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
      },
    );
  }

  private parseProtocolItems(protocol?: Protocol): ProtocolItem[] {
    if (!protocol) return [];
    let items: unknown;
    try {
      items = JSON.parse(protocol.items);
    } catch {
      throw new BadRequestException(
        'Un des protocoles à fusionner est illisible.',
      );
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
      throw new BadRequestException(
        'Un des protocoles à fusionner est illisible.',
      );
    }
    return items;
  }
}
