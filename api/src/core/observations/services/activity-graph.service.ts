import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { BaseService } from '@utils/services/base.service';
import { ActivityGraphRepository } from '../repositories/activity-graph.repository';
import { ActivityGraph } from '../entities/activity-graph.entity';
import {
  IPaginationOptions,
  IPaginationOutput,
  IConditions,
  OperatorEnum,
  TypeEnum,
} from '@utils/repositories/base.repositories';

@Injectable()
export class ActivityGraphService extends BaseService<
  ActivityGraph,
  ActivityGraphRepository
> {
  constructor(
    @InjectRepository(ActivityGraphRepository)
    private readonly activityGraphRepository: ActivityGraphRepository,
  ) {
    super(activityGraphRepository);
  }

  async findAndPaginateWithOptions(
    paginationOptions: IPaginationOptions,
    searchOptions?: {
      includes?: string[];
      searchString?: string;
      observationId?: number;
    },
  ): Promise<IPaginationOutput<ActivityGraph>> {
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
          value: searchOptions.searchString,
        });
      }
    }

    return this.findAndPaginate({
      ...paginationOptions,
      relations,
      conditions,
    });
  }

  public async create(
    options: { observationId: number },
    manager?: EntityManager,
  ) {
    const repository =
      manager?.getRepository(ActivityGraph) ?? this.activityGraphRepository;
    const activityGraph = repository.create({
      observation: {
        id: options.observationId,
      },
    });
    return repository.save(activityGraph);
  }

  public async clone(
    options: { activityGraphId: number; observationIdToCopyTo: number },
    manager?: EntityManager,
  ) {
    const repository =
      manager?.getRepository(ActivityGraph) ?? this.activityGraphRepository;
    const activityGraph = await repository.findOneBy({
      id: options.activityGraphId,
    });
    if (!activityGraph) {
      throw new NotFoundException('Activity graph not found');
    }

    const clonedActivityGraph = repository.create({
      ...activityGraph,
      id: undefined,
      observation: {
        id: options.observationIdToCopyTo,
      },
    });
    return repository.save(clonedActivityGraph);
  }
}
