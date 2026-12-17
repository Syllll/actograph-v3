import { BadRequestException } from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { IPaginationOptions } from '@utils/repositories/base.repositories';

export function validateWebPaginationSort(
  { orderBy, order }: IPaginationOptions,
  repository: { allProperties(): string[] },
): void {
  if (!isWebMode()) return;
  if (orderBy !== undefined && !repository.allProperties().includes(orderBy)) {
    throw new BadRequestException('Invalid sort column');
  }
  if (order !== undefined && order !== 'ASC' && order !== 'DESC') {
    throw new BadRequestException('Invalid sort direction');
  }
}
