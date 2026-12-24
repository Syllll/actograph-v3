import { ProtocolRepository } from '@core/observations/repositories/protocol.repository';
import { ProtocolService } from './index.service';
import { Protocol } from '@core/observations/entities/protocol.entity';
import {
  IPaginationOptions,
  IPaginationOutput,
  IConditions,
  TypeEnum,
  OperatorEnum,
} from '@utils/repositories/base.repositories';
import { NotFoundException } from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { toListItem, WithListObservation } from '../observation/list-meta';

export class Find {
  constructor(
    private readonly protocolService: ProtocolService,
    private readonly protocolRepository: ProtocolRepository,
  ) {}

  async findOneFromObservation(
    observationId: number,
    options?: {
      relations?: string[];
    },
  ): Promise<Protocol> {
    const protocol = await this.protocolRepository.findOne({
      where: {
        observation: {
          id: observationId,
        },
      },
      relations: [...(options?.relations || [])],
    });

    if (!protocol) {
      throw new NotFoundException('Protocol not found');
    }

    return protocol;
  }

  async findAndPaginateWithOptions(
    paginationOptions: IPaginationOptions,
    searchOptions?: {
      includes?: string[];
      searchString?: string;
      userId?: number;
      observationId?: number;
    },
  ): Promise<IPaginationOutput<WithListObservation<Protocol>>> {
    const relations = [
      ...(paginationOptions.relations || []),
      ...(searchOptions?.includes || []),
    ];

    const conditions: IConditions[] = [];

    if (searchOptions) {
      if (searchOptions.userId) {
        const ownerRelation = isWebMode() ? 'observation' : 'user';
        if (!relations.includes(ownerRelation)) {
          relations.push(ownerRelation);
        }

        conditions.push({
          type: TypeEnum.AND,
          key: ownerRelation === 'observation' ? 'observation.user' : 'user.id',
          operator: OperatorEnum.EQUAL,
          value: searchOptions.userId,
        });
      }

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

    const page = await this.protocolService.findAndPaginate({
      ...paginationOptions,
      relations,
      conditions,
    });
    return { ...page, results: page.results.map(toListItem) };
  }
}
