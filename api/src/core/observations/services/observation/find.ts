import { EntityManager } from 'typeorm';
import { Observation } from '@core/observations/entities/observation.entity';
import {
  IPaginationOptions,
  IPaginationOutput,
  IConditions,
  TypeEnum,
  OperatorEnum,
} from '@utils/repositories/base.repositories';
import { ObservationService } from './index.service';
import { ObservationListItem, toListObservation } from './list-meta';
import { ObservationRepository } from '@core/observations/repositories/obsavation.repository';

export class Find {
  constructor(
    private observationService: ObservationService,
    private observationRepository: ObservationRepository,
  ) {}

  // Return the number of observations with the same name, for a given user and excluding the last ({number})
  async findObservationsCountWithSameName(
    options: { userId: number; name: string },
    manager?: EntityManager,
  ): Promise<number> {
    // Extract the base name (removing any trailing numbering pattern)
    const baseName = options.name.replace(/\s*\(\d+\)$/, '');

    // Find observations with the same base name
    const repository =
      manager?.getRepository(Observation) ?? this.observationRepository;
    const observations = await repository.find({
      where: {
        user: { id: options.userId },
      },
    });

    // Count observations that match the base name or follow the pattern "baseName (n)"
    // User-supplied names (notably brackets and parentheses) are literal.
    const matchingObservations = observations.filter(({ name }) => {
      if (!name?.startsWith(baseName)) return false;
      const suffix = name.slice(baseName.length);
      return suffix === '' || /^\s*\(\d+\)$/.test(suffix);
    });

    return matchingObservations.length;
  }

  async generateUniqueImportName(
    originalName: string,
    userId: number,
    manager?: EntityManager,
  ): Promise<string> {
    const repository =
      manager?.getRepository(Observation) ?? this.observationRepository;
    const observations = await repository.find({
      where: { user: { id: userId } },
      select: { name: true },
    });
    const names = new Set(observations.map(({ name }) => name));
    if (!names.has(originalName)) return originalName;

    let candidate = `Copie de ${originalName}`;
    let copyNumber = 1;
    while (names.has(candidate)) {
      candidate = `Copie (${++copyNumber}) de ${originalName}`;
    }
    return candidate;
  }

  async findAllForUser(userId: number): Promise<ObservationListItem[]> {
    const observations = await this.observationRepository.find({
      where: {
        user: { id: userId },
      },
      // Protocol JSON is needed by protocol-copy pickers (create / import).
      relations: ['protocol'],
    });
    return observations.map(toListObservation);
  }

  async findAndPaginateWithOptions(
    paginationOptions: IPaginationOptions,
    searchOptions?: {
      includes?: string[];
      userId?: number;
      searchString?: string;
      observationId?: number;
    },
  ): Promise<IPaginationOutput<ObservationListItem>> {
    const relations = [
      ...(paginationOptions.relations || []),
      ...(searchOptions?.includes || []),
    ];

    const conditions: IConditions[] = [];

    if (searchOptions) {
      if (searchOptions.userId) {
        if (!relations.includes('user')) {
          relations.push('user');
        }

        conditions.push({
          type: TypeEnum.AND,
          key: 'user.id',
          operator: OperatorEnum.EQUAL,
          value: searchOptions.userId,
        });
      }

      if (searchOptions.observationId) {
        conditions.push({
          type: TypeEnum.AND,
          key: 'id',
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
          key: 'name',
          operator: OperatorEnum.LIKE,
          caseless: true,
          value: searchOptions.searchString,
        });
      }
    }

    const page = await this.observationService.findAndPaginate({
      ...paginationOptions,
      relations,
      conditions,
    });
    return { ...page, results: page.results.map(toListObservation) };
  }
}
