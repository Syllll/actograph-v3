import type { SelectQueryBuilder } from 'typeorm';
import {
  BaseRepository,
  IPaginationOptions,
  IPaginationOutput,
} from '../../../utils/repositories/base.repositories';

import { CustomRepository } from 'src/database/typeorm-ex.decorator';
import { Reading } from '../entities/reading.entity';

@CustomRepository(Reading)
export class ReadingRepository extends BaseRepository<Reading> {
  protected override addSecondaryOrder(
    qb: SelectQueryBuilder<Reading>,
    field: string,
    order: 'ASC' | 'DESC',
  ): void {
    if (field !== 'sortOrder') return super.addSecondaryOrder(qb, field, order);

    // Keep the computed key available in TypeORM's DISTINCT pagination query.
    qb.addSelect(
      `COALESCE(${qb.alias}.sortOrder, ${qb.alias}.id)`,
      'reading_position',
    ).addOrderBy('reading_position', order);
  }

  // Les horodatages peuvent être identiques. Stabiliser aussi les frontières
  // de pages pour que l'ordre de saisie reste le même après rechargement.
  public override findAndPaginate(
    options: IPaginationOptions,
  ): Promise<IPaginationOutput<Reading>> {
    return super.findAndPaginate({
      ...options,
      additionalOrderBy:
        options.orderBy === 'dateTime'
          ? ['sortOrder', 'id']
          : options.additionalOrderBy,
    });
  }
}
