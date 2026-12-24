import { ReadingTypeEnum } from '@actograph/core';
import { ValidateBy, ValidationArguments } from 'class-validator';

/**
 * Nom d'un relevé. Un relevé de données désigne son observable par ce nom : il
 * est obligatoire. Début, Fin et les pauses peuvent n'en avoir aucun (absent,
 * `null` ou vide).
 */
export function IsReadingName(): PropertyDecorator {
  return ValidateBy({
    name: 'isReadingName',
    validator: {
      validate: (value: unknown, args?: ValidationArguments) => {
        if (value === undefined || value === null || value === '') {
          const { type } = (args?.object ?? {}) as { type?: unknown };
          return type !== undefined && type !== ReadingTypeEnum.DATA;
        }
        return typeof value === 'string';
      },
      defaultMessage: () =>
        '$property must be a string, not empty for a data reading',
    },
  });
}
