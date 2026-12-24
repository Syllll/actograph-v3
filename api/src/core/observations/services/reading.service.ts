import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { BaseService } from '@utils/services/base.service';
import { readingsForCopy } from './reading-copy';
import { toListItem } from './observation/list-meta';
import { ReadingRepository } from '../repositories/reading.repository';
import { Reading } from '../entities/reading.entity';
import { ReadingTypeEnum } from '@actograph/core';
import { EntityManager, In, IsNull } from 'typeorm';
import {
  IPaginationOptions,
  IConditions,
  OperatorEnum,
  IPaginationOutput,
  TypeEnum,
} from '@utils/repositories/base.repositories';
import { ObservationService } from './observation/index.service';
import {
  lockActiveObservationWrite,
  withObservationWriteLocks,
  withObservationWriteTransaction,
} from './observation-write-lock';

type ReadingCreateInput = {
  tempId?: string | null;
  name: string;
  description?: string | null;
  observationId: number;
  type: ReadingTypeEnum;
  dateTime: Date;
  sortOrder?: number | null;
};

type ReadingUpdateInput = {
  id?: number;
  tempId?: string | null;
  name?: string;
  description?: string | null;
  type?: ReadingTypeEnum;
  dateTime?: Date;
  sortOrder?: number | null;
};

@Injectable()
export class ReadingService extends BaseService<Reading, ReadingRepository> {
  constructor(
    @InjectRepository(ReadingRepository)
    private readonly readingRepository: ReadingRepository,
    @Inject(forwardRef(() => ObservationService))
    private readonly observationService: ObservationService,
  ) {
    super(readingRepository);
  }

  async findAndPaginateWithOptions(
    paginationOptions: IPaginationOptions,
    searchOptions?: {
      includes?: string[];
      searchString?: string;
      observationId?: number;
    },
  ): Promise<IPaginationOutput<Reading>> {
    const relations = [
      ...(paginationOptions.relations || []),
      ...(searchOptions?.includes || []),
    ];

    const conditions: IConditions[] = [];

    if (searchOptions) {
      if (searchOptions.observationId) {
        if (!relations.includes('observation')) {
          relations.push('observation');
        }

        conditions.push({
          type: TypeEnum.AND,
          key: 'observation.id',
          operator: OperatorEnum.EQUAL,
          value: searchOptions.observationId,
        });
      }

      if (
        searchOptions.searchString?.length &&
        searchOptions.searchString !== '*'
      ) {
        conditions.push({
          type: TypeEnum.AND,
          key: 'observation.name',
          operator: OperatorEnum.LIKE,
          caseless: true,
          value: searchOptions.searchString,
        });
      }
    }

    const page = await this.findAndPaginate({
      ...paginationOptions,
      relations,
      conditions,
    });
    return { ...page, results: page.results.map(toListItem) };
  }

  public async create(options: {
    name: string;
    description?: string;
    observationId: number;
    type: ReadingTypeEnum;
    dateTime: Date;
    sortOrder?: number | null;
  }) {
    return withObservationWriteLocks(
      this.readingRepository.manager.connection,
      [options.observationId],
      () =>
        this.readingRepository.manager.transaction(async (manager) => {
          await lockActiveObservationWrite(manager, options.observationId);
          const repository = manager.getRepository(Reading);
          const reading = repository.create({
            name: options.name,
            description: options.description,
            observation: { id: options.observationId },
            type: options.type,
            dateTime: options.dateTime,
            sortOrder: options.sortOrder,
          });
          return repository.save(reading);
        }),
    );
  }

  // Create several readings at once
  public async createMany(
    readings: {
      tempId?: string | null;
      name: string;
      description?: string | null;
      observationId: number;
      type: ReadingTypeEnum;
      dateTime: Date;
      sortOrder?: number | null;
    }[],
    manager?: EntityManager,
  ) {
    const observationIds = readings.map(({ observationId }) => observationId);
    const create = async (manager: EntityManager) => {
      for (const observationId of [...new Set(observationIds)].sort(
        (left, right) => left - right,
      )) {
        await lockActiveObservationWrite(manager, observationId);
      }
      const repository = manager.getRepository(Reading);

      const idsByObservation = new Map<number, Set<string>>();
      for (const reading of readings) {
        if (!reading.tempId) continue;
        const tempIds =
          idsByObservation.get(reading.observationId) ?? new Set<string>();
        tempIds.add(reading.tempId);
        idsByObservation.set(reading.observationId, tempIds);
      }

      const key = (observationId: number, tempId: string) =>
        `${observationId}\0${tempId}`;
      const existingByKey = new Map<string, Reading>();
      for (const [observationId, tempIds] of idsByObservation) {
        const allTempIds = [...tempIds];
        // Bound SQLite's parameter count for large imports and offline batches.
        for (let offset = 0; offset < allTempIds.length; offset += 500) {
          const existing = await repository.find({
            where: {
              observation: { id: observationId },
              tempId: In(allTempIds.slice(offset, offset + 500)),
            },
            order: { id: 'ASC' },
          });
          for (const row of existing) {
            if (row.tempId) {
              // A legacy database can already contain duplicated tempIds. Keep
              // returning its first row without modifying or deleting user data.
              const rowKey = key(observationId, row.tempId);
              if (!existingByKey.has(rowKey)) existingByKey.set(rowKey, row);
            }
          }
        }
      }

      const toCreate: Reading[] = [];
      const pendingByKey = new Map<string, number>();
      const positions: Array<Reading | number> = [];
      for (const reading of readings) {
        const readingKey = reading.tempId
          ? key(reading.observationId, reading.tempId)
          : null;
        if (readingKey) {
          const known =
            existingByKey.get(readingKey) ?? pendingByKey.get(readingKey);
          if (known !== undefined) {
            positions.push(known);
            continue;
          }
        }
        const entity = repository.create({
          name: reading.name,
          description: reading.description,
          observation: { id: reading.observationId },
          type: reading.type,
          dateTime: reading.dateTime,
          sortOrder: reading.sortOrder,
          tempId: reading.tempId,
        });
        const index = toCreate.push(entity) - 1;
        positions.push(index);
        if (readingKey) pendingByKey.set(readingKey, index);
      }
      // TypeORM save(array) uses one transaction. A later invalid row cannot
      // leave earlier readings committed while the client retries the batch.
      const created =
        toCreate.length > 0
          ? await repository.save(toCreate, { chunk: 500 })
          : [];
      return positions.map((position) =>
        typeof position === 'number' ? created[position] : position,
      );
    };

    return manager
      ? create(manager)
      : withObservationWriteTransaction(
          this.readingRepository.manager.connection,
          observationIds,
          create,
        );
  }

  public async removeAllForObservation(observationId: number) {
    return withObservationWriteLocks(
      this.readingRepository.manager.connection,
      [observationId],
      () =>
        this.readingRepository.manager.transaction(async (manager) => {
          await lockActiveObservationWrite(manager, observationId);
          await manager.softDelete(Reading, {
            observation: { id: observationId },
            deletedAt: IsNull(),
          });
        }),
    );
  }

  public async cloneAndAttributeToObservation(
    options: {
      observationIdToCopyFrom: number;
      observationIdToCopyTo: number;
      // Si vrai, décale toutes les dates des relevés clonés pour que le
      // dernier relevé (le plus tardif) tombe à l'instant de la copie.
      // Utilisé pour les chroniques exemples : ainsi, tout relevé ajouté
      // ensuite par l'utilisateur (horodaté avec l'heure réelle) tombe
      // juste après les relevés de démonstration, au lieu d'en être
      // séparé par l'écart entre la date de création de l'exemple et
      // aujourd'hui.
      rebaseLastReadingToNow?: boolean;
    },
    manager?: EntityManager,
  ) {
    // Find the readings to clone
    const repository =
      manager?.getRepository(Reading) ?? this.readingRepository;
    const readings = await repository.find({
      where: { observation: { id: options.observationIdToCopyFrom } },
    });
    if (readings.length === 0) {
      return;
    }

    const ordered = readingsForCopy(readings);
    const offsetMs = options.rebaseLastReadingToNow
      ? Date.now() - ordered[ordered.length - 1].dateTime.getTime()
      : 0;

    await this.createMany(
      ordered.map((r) => {
        return {
          name: r.name ?? '',
          description: r.description ?? '',
          observationId: options.observationIdToCopyTo,
          type: r.type,
          dateTime: options.rebaseLastReadingToNow
            ? new Date(new Date(r.dateTime).getTime() + offsetMs)
            : r.dateTime,
          sortOrder: r.sortOrder,
        };
      }),
      manager,
    );
  }

  public async removeMany(readingIds: number[], observationId: number) {
    if (!readingIds.length) return;
    return withObservationWriteTransaction(
      this.readingRepository.manager.connection,
      [observationId],
      async (manager) => {
        await lockActiveObservationWrite(manager, observationId);
        await this.removeWithinTransaction(manager, readingIds, observationId);
      },
    );
  }

  private async removeWithinTransaction(
    manager: EntityManager,
    readingIds: number[],
    observationId: number,
  ): Promise<void> {
    // Both the membership check and deletion happen under the same lock.
    // Roll back every chunk for an unknown, repeated or unrelated ID.
    for (let offset = 0; offset < readingIds.length; offset += 500) {
      const ids = readingIds.slice(offset, offset + 500);
      const result = await manager.softDelete(Reading, {
        id: In(ids),
        observation: { id: observationId },
        deletedAt: IsNull(),
      });
      if (result.affected !== ids.length) {
        throw new NotFoundException('Some readings were not found');
      }
    }
  }

  public async updateMany(
    readings: ReadingUpdateInput[],
    observationId: number,
  ) {
    return withObservationWriteLocks(
      this.readingRepository.manager.connection,
      [observationId],
      () =>
        this.readingRepository.manager.transaction(async (manager) => {
          await lockActiveObservationWrite(manager, observationId);
          return this.updateWithinTransaction(manager, readings, observationId);
        }),
    );
  }

  private async updateWithinTransaction(
    manager: EntityManager,
    readings: ReadingUpdateInput[],
    observationId: number,
  ): Promise<Reading[]> {
    const repository = manager.getRepository(Reading);
    const updatedReadings: Reading[] = [];

    for (const reading of readings) {
      const existingReading =
        reading.id != null
          ? await repository.findOne({
              where: {
                id: reading.id,
                observation: { id: observationId },
              },
            })
          : reading.tempId
          ? await repository.findOne({
              where: {
                tempId: reading.tempId,
                observation: { id: observationId },
              },
            })
          : null;
      if (!existingReading) {
        if (reading.id == null && !reading.tempId) {
          throw new BadRequestException(
            'Temp ID is required for readings without id',
          );
        }
        throw new NotFoundException(
          reading.id != null
            ? `Reading with id ${reading.id} not found`
            : `Reading not found with temp ID ${reading.tempId}`,
        );
      }

      const patch: Partial<Reading> = {};
      if (reading.name !== undefined) patch.name = reading.name;
      if (reading.description !== undefined)
        patch.description = reading.description;
      if (reading.type !== undefined) patch.type = reading.type;
      if (reading.dateTime !== undefined) {
        patch.dateTime =
          reading.dateTime instanceof Date
            ? reading.dateTime
            : new Date(reading.dateTime);
      }
      if (reading.tempId !== undefined) patch.tempId = reading.tempId;
      if (reading.sortOrder !== undefined) patch.sortOrder = reading.sortOrder;

      if (Object.keys(patch).length > 0) {
        const result = await manager.update(
          Reading,
          {
            id: existingReading.id,
            observation: { id: observationId },
            deletedAt: IsNull(),
          },
          patch,
        );
        if (!result.affected) {
          throw new NotFoundException(
            `Reading with id ${existingReading.id} not found`,
          );
        }
      }

      const updatedReading = await repository.findOne({
        where: {
          id: existingReading.id,
          observation: { id: observationId },
        },
      });
      if (!updatedReading) {
        throw new NotFoundException(
          `Reading with id ${existingReading.id} not found`,
        );
      }
      updatedReadings.push(updatedReading);
    }

    return updatedReadings;
  }

  /**
   * Écrit un lot de relevés d'une chronique en une seule transaction :
   * suppressions, puis mises à jour, puis créations. Une erreur annule tout
   * le lot (édition d'une plage : rien n'est écrit à moitié).
   */
  public async applyBatch(options: {
    observationId: number;
    create: Omit<ReadingCreateInput, 'observationId'>[];
    update: ReadingUpdateInput[];
    deleteIds: number[];
  }): Promise<{
    created: Reading[];
    updated: Reading[];
    deletedIds: number[];
  }> {
    const { observationId } = options;
    return withObservationWriteTransaction(
      this.readingRepository.manager.connection,
      [observationId],
      async (manager) => {
        await lockActiveObservationWrite(manager, observationId);
        // Même rigueur que PATCH : une mise à jour désigne un relevé enregistré
        // par son identifiant (jamais par `tempId` seul), et aucun identifiant
        // n'apparaît deux fois dans le lot (mises à jour et suppressions).
        if (options.update.some((reading) => reading.id == null)) {
          throw new NotFoundException('Some readings were not found');
        }
        const ids = [
          ...options.deleteIds,
          ...options.update.map((reading) => reading.id as number),
        ];
        if (new Set(ids).size !== ids.length) {
          throw new NotFoundException('Some readings were not found');
        }
        if (options.deleteIds.length > 0) {
          await this.removeWithinTransaction(
            manager,
            options.deleteIds,
            observationId,
          );
        }
        const updated =
          options.update.length > 0
            ? await this.updateWithinTransaction(
                manager,
                options.update,
                observationId,
              )
            : [];
        const created =
          options.create.length > 0
            ? await this.createMany(
                options.create.map((reading) => ({
                  ...reading,
                  observationId,
                })),
                manager,
              )
            : [];
        return { created, updated, deletedIds: [...options.deleteIds] };
      },
    );
  }
}
