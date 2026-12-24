import { ReadingTypeEnum } from '../enums';
import type { RangeOperation } from '../utils/state-ranges';
import type { ReadingBatchOperation } from './types';

/**
 * Opérations d'un plan de plage en opérations de lot. Un état et une fin
 * explicite sont tous deux des relevés de données : seul leur nom les distingue.
 */
export function rangeOperationsToBatch(operations: readonly RangeOperation[]): ReadingBatchOperation[] {
  return operations.map((operation, index): ReadingBatchOperation => {
    if (operation.type === 'delete') return { type: 'delete', readingId: operation.readingId };
    if (operation.type === 'create') {
      return {
        type: 'create',
        key: `new:${index}`,
        reading: { type: ReadingTypeEnum.DATA, name: operation.name, dateTime: operation.dateTime },
      };
    }
    return {
      type: 'update',
      readingId: operation.readingId,
      patch: {
        ...(operation.name !== undefined ? { name: operation.name } : {}),
        ...(operation.dateTime ? { dateTime: operation.dateTime } : {}),
      },
    };
  });
}
